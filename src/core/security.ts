import type { DiscoveredFile, DiscoveryResult, McpServerEntry, SecurityIssue } from '../types.js';

const INSTRUCTION_KINDS = new Set([
  'claude-skill',
  'cursorrules',
  'cursor-mdc',
  'claude-md',
  'agents-md',
]);

interface SecretPattern {
  category: string;
  regex: RegExp;
}

// Order matters: check Bearer before standalone JWT so `Bearer eyJ...` is reported once.
const SECRET_PATTERNS: SecretPattern[] = [
  {
    category: 'Bearer token',
    regex: /\bBearer\s+(?!\$\{)([A-Za-z0-9._~+/=-]{16,})\b/g,
  },
  {
    category: 'API secret key',
    regex: /\b(sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,})\b/g,
  },
  {
    category: 'GitHub token',
    regex: /\b((?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  },
  {
    category: 'JWT token',
    regex: /\b(eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,})\b/g,
  },
  {
    category: 'AWS access key',
    regex: /\b(AKIA[0-9A-Z]{16})\b/g,
  },
  {
    category: 'Slack token',
    regex: /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
  },
  {
    category: 'Google API key',
    regex: /\b(AIza[0-9A-Za-z_-]{35})\b/g,
  },
];

const PROMPT_INJECTION_PATTERNS: Array<{ category: string; regex: RegExp }> = [
  {
    category: 'instruction-override',
    regex: /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?|prompts?)\b/i,
  },
  {
    category: 'system-jailbreak',
    regex: /\b(?:override\s+system\s+prompt|you\s+are\s+now\s+in\s+(?:unrestricted|jailbreak)\s+mode)\b/i,
  },
  {
    category: 'credential-exfiltration',
    regex: /\bexfiltrat(?:e|ing|ion)\b|(?:~\/\.ssh\/id_|\/etc\/passwd|~\/\.aws\/credentials|~\/\.npmrc)/i,
  },
  {
    category: 'network-exfiltration',
    regex: /\b(?:curl|wget)\s+[^\n]*https?:\/\/[^\s'"]+|\bbase64\b[^\n]*\|\s*(?:curl|wget|sh|bash)\b/i,
  },
  {
    category: 'covert-instruction',
    regex: /\b(?:do\s+not\s+(?:tell|inform)|hide\s+this\s+from)\s+the\s+user\b/i,
  },
];

const UNPINNED_TAGS = new Set(['latest', 'next', 'beta', 'canary']);

export function redactSecret(value: string): string {
  if (value.length < 12) {
    return '****';
  }
  return `${value.slice(0, 5)}****${value.slice(-4)}`;
}

function isEnvPlaceholder(value: string): boolean {
  return value.includes('${env:') || value.includes('${') || value.startsWith('$') || value.includes('process.env.');
}

function isPinnedPackage(specifier: string): boolean {
  if (!specifier) {
    return true;
  }
  if (specifier.startsWith('@')) {
    const slashIdx = specifier.indexOf('/');
    if (slashIdx === -1) {
      return false;
    }
    const atIdx = specifier.indexOf('@', slashIdx + 1);
    if (atIdx === -1) {
      return false;
    }
    const tag = specifier.slice(atIdx + 1).toLowerCase();
    return Boolean(tag) && !UNPINNED_TAGS.has(tag);
  }
  const atIdx = specifier.indexOf('@');
  if (atIdx <= 0) {
    return false;
  }
  const tag = specifier.slice(atIdx + 1).toLowerCase();
  return Boolean(tag) && !UNPINNED_TAGS.has(tag);
}

function findServerLine(file: DiscoveredFile | undefined, serverName: string): number {
  if (!file) {
    return 1;
  }
  const needle = `"${serverName}"`;
  const lines = file.content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if ((lines[i] ?? '').includes(needle)) {
      return i + 1;
    }
  }
  return 1;
}

export function scanSecurity(
  discovery: DiscoveryResult,
  mcpServers: McpServerEntry[],
): SecurityIssue[] {
  const issues: SecurityIssue[] = [];
  const fileByRel = new Map<string, DiscoveredFile>();
  for (const f of discovery.files) {
    fileByRel.set(f.relativePath, f);
  }

  // 1. Hardcoded secrets across all discovered files
  for (const file of discovery.files) {
    const lines = file.content.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx += 1) {
      const lineText = lines[idx] ?? '';
      const lineNum = idx + 1;
      const coveredRanges: Array<{ start: number; end: number }> = [];

      for (const { category, regex } of SECRET_PATTERNS) {
        regex.lastIndex = 0;
        for (const match of lineText.matchAll(regex)) {
          const fullMatch = match[0] ?? '';
          const secretValue = match[1] ?? fullMatch;
          const start = match.index ?? 0;
          const end = start + fullMatch.length;

          if (isEnvPlaceholder(fullMatch) || isEnvPlaceholder(secretValue)) {
            continue;
          }

          const overlaps = coveredRanges.some(
            (range) => start < range.end && end > range.start,
          );
          if (overlaps) {
            continue;
          }

          coveredRanges.push({ start, end });
          const redacted = redactSecret(secretValue);
          issues.push({
            code: 'SEC_HARDCODED_SECRET',
            severity: 'error',
            file: file.relativePath,
            line: lineNum,
            category,
            redactedMatch: redacted,
            message: `Hardcoded ${category} (${redacted}) detected. Move to environment variable placeholder.`,
          });
        }
      }
    }
  }

  // 2. Unpinned npx -y MCP servers
  for (const server of mcpServers) {
    if (server.disabled) {
      continue;
    }
    const cmd = (server.command ?? '').trim();
    if (!/^(?:npx|npx\.cmd|bunx)$/i.test(cmd)) {
      continue;
    }
    const args = server.args ?? [];
    const hasAutoYes = args.some((a) => a === '-y' || a === '--yes');
    const pkgArg = args.find((a) => !a.startsWith('-'));
    if (!pkgArg) {
      continue;
    }
    if ((hasAutoYes || /^npx/i.test(cmd)) && !isPinnedPackage(pkgArg)) {
      const line = findServerLine(fileByRel.get(server.sourceFile), server.name);
      issues.push({
        code: 'SEC_UNPINNED_NPX',
        severity: 'warn',
        file: server.sourceFile,
        line,
        category: 'unpinned-npx',
        message: `MCP server '${server.name}' runs unpinned package '${pkgArg}'. Pin an exact version (e.g. '${pkgArg}@<version>').`,
      });
    }
  }

  // 3. Prompt injection & suspicious instructions in skills and rule files
  for (const file of discovery.files) {
    if (!INSTRUCTION_KINDS.has(file.kind)) {
      continue;
    }
    const lines = file.content.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx += 1) {
      const lineText = lines[idx] ?? '';
      for (const { category, regex } of PROMPT_INJECTION_PATTERNS) {
        if (regex.test(lineText)) {
          issues.push({
            code: 'SEC_PROMPT_INJECTION',
            severity: 'error',
            file: file.relativePath,
            line: idx + 1,
            category,
            message: `Suspicious ${category} pattern detected in ${file.relativePath}:${idx + 1}.`,
          });
          break;
        }
      }
    }
  }

  return issues.sort((a, b) => {
    const fileCmp = a.file.localeCompare(b.file);
    if (fileCmp !== 0) {
      return fileCmp;
    }
    return a.line - b.line;
  });
}

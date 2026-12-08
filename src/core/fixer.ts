import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { FixPlan, PlannedFileEdit } from '../types.js';
import { createStyler } from '../utils/ansi.js';
import { detectConflicts } from './conflicts.js';
import { discoverConfigs } from './discovery.js';
import { redactSecret } from './security.js';

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bBearer\s+([A-Za-z0-9._~+/=-]{16,})\b/,
  /\b(sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,})\b/,
  /\b((?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  /\b(eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,})\b/,
  /\b(AKIA[0-9A-Z]{16})\b/,
  /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/,
  /\b(AIza[0-9A-Za-z_-]{35})\b/,
];

function isEnvPlaceholder(value: string): boolean {
  return (
    value.includes('${env:') ||
    value.includes('${') ||
    value.startsWith('$') ||
    value.includes('process.env.')
  );
}

function matchesSecretValue(value: string): boolean {
  if (isEnvPlaceholder(value)) {
    return false;
  }
  return SECRET_VALUE_PATTERNS.some((re) => re.test(value));
}

function redactLineSecrets(line: string): string {
  let result = line;
  const globalPatterns: RegExp[] = [
    /\bBearer\s+(?!\$\{)([A-Za-z0-9._~+/=-]{16,})\b/g,
    /\b(sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,})\b/g,
    /\b((?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    /\b(eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,})\b/g,
    /\b(AKIA[0-9A-Z]{16})\b/g,
    /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
    /\b(AIza[0-9A-Za-z_-]{35})\b/g,
  ];

  for (const re of globalPatterns) {
    result = result.replace(re, (full, captured: string) => {
      const token = captured ?? full;
      const redacted = redactSecret(token);
      return full.replace(token, redacted);
    });
  }
  return result;
}

function buildSafeDiffLines(before: string, after: string, maxLines = 24): string[] {
  const beforeLines = before ? before.split(/\r?\n/) : [];
  const afterLines = after ? after.split(/\r?\n/) : [];
  const diff: string[] = [];

  const maxLen = Math.max(beforeLines.length, afterLines.length);
  for (let i = 0; i < maxLen; i += 1) {
    const b = beforeLines[i];
    const a = afterLines[i];
    if (b === a) {
      continue;
    }
    if (b !== undefined) {
      diff.push(`- L${i + 1}: ${redactLineSecrets(b)}`);
    }
    if (a !== undefined) {
      diff.push(`+ L${i + 1}: ${redactLineSecrets(a)}`);
    }
    if (diff.length >= maxLines) {
      diff.push('  ... (diff truncated)');
      break;
    }
  }

  return diff;
}

function keeperPriority(relativePath: string): number {
  if (relativePath === 'CLAUDE.md') return 1;
  if (relativePath === 'AGENTS.md') return 2;
  if (relativePath.startsWith('.cursor/rules/') && relativePath.endsWith('.mdc')) return 3;
  if (relativePath === '.cursorrules') return 4;
  return 5;
}

export async function planDoctorFixes(options: { targetDir: string }): Promise<FixPlan> {
  const targetDir = path.resolve(options.targetDir);
  const discovery = await discoverConfigs({
    rootDir: targetDir,
    includeUserConfig: false,
  });

  const edits: PlannedFileEdit[] = [];
  let extractedSecretsCount = 0;
  let removedDuplicateBlocksCount = 0;
  const envVarsToAdd: string[] = [];
  const envVarsSeen = new Set<string>();

  // Fix A: Extract hardcoded secrets from project MCP configs
  for (const file of discovery.files) {
    if (file.kind !== 'mcp-config') {
      continue;
    }

    let parsed: Record<string, unknown>;
    try {
      const raw = JSON.parse(file.content);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        continue;
      }
      parsed = raw as Record<string, unknown>;
    } catch {
      continue;
    }

    const mcpServers = parsed.mcpServers;
    if (!mcpServers || typeof mcpServers !== 'object' || Array.isArray(mcpServers)) {
      continue;
    }

    let fileModified = false;
    let fileExtracted = 0;

    for (const serverCfg of Object.values(mcpServers as Record<string, unknown>)) {
      if (!serverCfg || typeof serverCfg !== 'object' || Array.isArray(serverCfg)) {
        continue;
      }
      const cfg = serverCfg as Record<string, unknown>;
      if (!cfg.env || typeof cfg.env !== 'object' || Array.isArray(cfg.env)) {
        continue;
      }

      const envObj = cfg.env as Record<string, unknown>;
      for (const [envKey, envVal] of Object.entries(envObj)) {
        if (typeof envVal !== 'string') {
          continue;
        }
        if (matchesSecretValue(envVal)) {
          const varName = envKey.toUpperCase().replace(/[^A-Z0-9_]/g, '_') || 'SECRET_TOKEN';
          envObj[envKey] = `\${env:${varName}}`;
          fileModified = true;
          fileExtracted += 1;
          extractedSecretsCount += 1;
          if (!envVarsSeen.has(varName)) {
            envVarsSeen.add(varName);
            envVarsToAdd.push(varName);
          }
        }
      }
    }

    if (fileModified) {
      const after = `${JSON.stringify(parsed, null, 2)}\n`;
      edits.push({
        relativePath: file.relativePath,
        absolutePath: file.path,
        action: 'update',
        summary: `Extract ${fileExtracted} hardcoded secret${fileExtracted === 1 ? '' : 's'} to \${env:...} placeholders`,
        before: file.content,
        after,
        diffLines: buildSafeDiffLines(file.content, after),
      });
    }
  }

  // Plan .env.example update/creation if secrets were extracted
  const envVarsAdded: string[] = [];
  if (envVarsToAdd.length > 0) {
    const envExamplePath = path.join(targetDir, '.env.example');
    let existingContent = '';
    let exists = false;
    try {
      existingContent = await fs.readFile(envExamplePath, 'utf8');
      exists = true;
    } catch {
      exists = false;
    }

    const existingKeys = new Set<string>();
    for (const line of existingContent.split(/\r?\n/)) {
      const m = /^([A-Za-z0-9_]+)\s*=/.exec(line.trim());
      if (m && m[1]) {
        existingKeys.add(m[1]);
      }
    }

    const newLines: string[] = [];
    for (const varName of envVarsToAdd) {
      if (!existingKeys.has(varName)) {
        newLines.push(`${varName}=replace_me`);
        envVarsAdded.push(varName);
      }
    }

    if (newLines.length > 0) {
      const prefix =
        existingContent.length > 0 && !existingContent.endsWith('\n')
          ? `${existingContent}\n`
          : existingContent;
      const after = `${prefix}${newLines.join('\n')}\n`;
      edits.push({
        relativePath: '.env.example',
        absolutePath: envExamplePath,
        action: exists ? 'update' : 'create',
        summary: `Add ${newLines.length} placeholder env var${newLines.length === 1 ? '' : 's'}`,
        before: existingContent,
        after,
        diffLines: buildSafeDiffLines(existingContent, after),
      });
    }
  }

  // Fix B: Remove exact duplicate rule blocks safely
  const conflicts = detectConflicts(discovery);
  const duplicateConflicts = conflicts.filter((c) => c.code === 'CONFLICT_DUPLICATE_BLOCK');

  const removalsByFile = new Map<string, Array<{ startLine: number; endLine: number }>>();

  for (const conflict of duplicateConflicts) {
    if (conflict.occurrences.length < 2) {
      continue;
    }

    const sortedOccurrences = [...conflict.occurrences].sort((a, b) => {
      const prioDiff = keeperPriority(a.file) - keeperPriority(b.file);
      if (prioDiff !== 0) {
        return prioDiff;
      }
      return a.file.localeCompare(b.file);
    });

    // Keep index 0, remove from all others
    for (let i = 1; i < sortedOccurrences.length; i += 1) {
      const occ = sortedOccurrences[i];
      if (!occ) {
        continue;
      }
      const endLine = occ.endLine ?? occ.line;
      const list = removalsByFile.get(occ.file) ?? [];
      list.push({ startLine: occ.line, endLine });
      removalsByFile.set(occ.file, list);
      removedDuplicateBlocksCount += 1;
    }
  }

  for (const [relPath, ranges] of removalsByFile.entries()) {
    const file = discovery.files.find((f) => f.relativePath === relPath);
    if (!file) {
      continue;
    }

    const lines = file.content.split(/\r?\n/);
    const sortedRanges = [...ranges].sort((a, b) => b.startLine - a.startLine);

    for (const range of sortedRanges) {
      const startIdx = Math.max(0, range.startLine - 1);
      const count = Math.max(1, range.endLine - range.startLine + 1);
      lines.splice(startIdx, count);

      // Collapse consecutive blank lines left behind by block removal
      if (
        startIdx > 0 &&
        startIdx < lines.length &&
        (lines[startIdx - 1] ?? '').trim() === '' &&
        (lines[startIdx] ?? '').trim() === ''
      ) {
        lines.splice(startIdx, 1);
      } else if (startIdx === 0 && lines.length > 0 && (lines[0] ?? '').trim() === '') {
        lines.splice(0, 1);
      }
    }

    const joined = lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
    const after = joined ? `${joined}\n` : '';

    edits.push({
      relativePath: file.relativePath,
      absolutePath: file.path,
      action: 'update',
      summary: `Remove ${ranges.length} duplicate rule block${ranges.length === 1 ? '' : 's'}`,
      before: file.content,
      after,
      diffLines: buildSafeDiffLines(file.content, after),
    });
  }

  return {
    targetDir,
    edits,
    extractedSecretsCount,
    removedDuplicateBlocksCount,
    envVarsAdded,
  };
}

export async function applyDoctorFixes(plan: FixPlan): Promise<{ appliedFiles: string[] }> {
  const appliedFiles: string[] = [];

  for (const edit of plan.edits) {
    await fs.mkdir(path.dirname(edit.absolutePath), { recursive: true });
    await fs.writeFile(edit.absolutePath, edit.after, 'utf8');
    appliedFiles.push(edit.relativePath);
  }

  return { appliedFiles };
}

export function formatFixPreview(plan: FixPlan, options?: { useColor?: boolean }): string {
  const c = createStyler(options?.useColor ?? false);
  const lines: string[] = [];

  lines.push(c.bold(c.cyan(`stackx doctor --fix`)));
  lines.push(`${c.dim('Target:')} ${plan.targetDir}`);
  lines.push('');

  if (plan.edits.length === 0) {
    lines.push(`${c.green('✓')} No auto-fixable issues found.`);
    return lines.join('\n');
  }

  lines.push(
    c.bold(
      `Planned Changes (${plan.edits.length} file${plan.edits.length === 1 ? '' : 's'})`,
    ),
  );
  lines.push(
    `  ${c.dim('Secrets extracted:')} ${plan.extractedSecretsCount}  ` +
      `${c.dim('Duplicate blocks removed:')} ${plan.removedDuplicateBlocksCount}`,
  );
  lines.push('');

  for (const edit of plan.edits) {
    const tag = edit.action === 'create' ? c.green('[create]') : c.yellow('[update]');
    lines.push(`  ${tag} ${c.bold(edit.relativePath)} — ${edit.summary}`);
    for (const diffLine of edit.diffLines) {
      if (diffLine.startsWith('-')) {
        lines.push(`    ${c.red(diffLine)}`);
      } else if (diffLine.startsWith('+')) {
        lines.push(`    ${c.green(diffLine)}`);
      } else {
        lines.push(`    ${c.dim(diffLine)}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

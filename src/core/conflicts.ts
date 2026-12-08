import type { ConflictIssue, ConflictOccurrence, DiscoveredFile, DiscoveryResult } from '../types.js';
import { countExactTokens } from './tokens.js';

const RULE_KINDS = new Set(['cursorrules', 'cursor-mdc', 'claude-md', 'agents-md']);

function getBodyStartLineIndex(file: DiscoveredFile, lines: string[]): number {
  if (file.kind !== 'cursor-mdc' && file.kind !== 'claude-skill') {
    return 0;
  }
  const firstLine = (lines[0] ?? '').replace(/^\uFEFF/, '').trim();
  if (firstLine !== '---') {
    return 0;
  }
  for (let i = 1; i < lines.length; i += 1) {
    if ((lines[i] ?? '').trim() === '---') {
      return i + 1;
    }
  }
  return 0;
}

const PACKAGE_MANAGER_PATTERNS: Array<{ manager: string; regex: RegExp }> = [
  {
    manager: 'npm',
    regex: /\bnpm\s+(?:install|ci|run|test|start|i)\b|\bpackage\s+manager\s*:\s*`?npm`?/i,
  },
  {
    manager: 'pnpm',
    regex: /\bpnpm\s+(?:install|add|run|test|build|typecheck|dev|i)\b|\bpackage\s+manager\s*:\s*`?pnpm`?/i,
  },
  {
    manager: 'yarn',
    regex: /\byarn\s+(?:install|add|run|test|build|dev)\b|\bpackage\s+manager\s*:\s*`?yarn`?/i,
  },
  {
    manager: 'bun',
    regex: /\bbun\s+(?:install|add|run|test|build|dev)\b|\bpackage\s+manager\s*:\s*`?bun`?/i,
  },
];

interface DirectivePair {
  topic: string;
  sides: Array<{ label: string; regex: RegExp }>;
}

const DIRECTIVE_PAIRS: DirectivePair[] = [
  {
    topic: 'indentation',
    sides: [
      {
        label: '2 spaces',
        regex: /\b(?:use|indent(?:\s+with)?|prefer)\s+2\s+spaces?\b|\b2\s+spaces?\s+(?:for\s+)?indent/i,
      },
      {
        label: '4 spaces',
        regex: /\b(?:use|indent(?:\s+with)?|prefer)\s+4\s+spaces?\b|\b4\s+spaces?\s+(?:for\s+)?indent/i,
      },
      {
        label: 'tabs',
        regex: /\b(?:use|indent(?:\s+with)?|prefer)\s+tabs\b|\btabs\s+(?:for\s+)?indent/i,
      },
    ],
  },
  {
    topic: 'default exports',
    sides: [
      {
        label: 'avoid default exports',
        regex: /\b(?:avoid|no|never\s+use|ban)\s+default\s+exports?\b/i,
      },
      {
        label: 'prefer default exports',
        regex: /\b(?:prefer|always\s+use|require)\s+default\s+exports?\b/i,
      },
    ],
  },
  {
    topic: 'semicolons',
    sides: [
      {
        label: 'no semicolons',
        regex: /\b(?:no|omit|avoid|never\s+use)\s+semicolons?\b/i,
      },
      {
        label: 'require semicolons',
        regex: /\b(?:always\s+use|require|prefer)\s+semicolons?\b/i,
      },
    ],
  },
  {
    topic: 'module system',
    sides: [
      {
        label: 'CommonJS',
        regex: /\b(?:use|prefer|require)\s+commonjs\b|\bmust\s+use\s+require\(\)/i,
      },
      {
        label: 'ESM',
        regex: /\b(?:use|prefer|require)\s+(?:esm|es\s+modules)\b/i,
      },
    ],
  },
];

interface TextBlock {
  file: string;
  startLine: number;
  endLine: number;
  raw: string;
  normalized: string;
}

function extractBlocks(file: DiscoveredFile): TextBlock[] {
  const lines = file.content.split(/\r?\n/);
  const startIndex = getBodyStartLineIndex(file, lines);
  const blocks: TextBlock[] = [];

  let currentLines: string[] = [];
  let blockStartLine = startIndex + 1;

  const flush = (endLine: number): void => {
    if (currentLines.length === 0) {
      return;
    }
    const raw = currentLines.join('\n').trim();
    const isSingleHeading = currentLines.length === 1 && /^#+\s/.test(raw);
    const normalized = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    const wordCount = normalized ? normalized.split(' ').length : 0;

    if (!isSingleHeading && normalized.length >= 80 && wordCount >= 15) {
      blocks.push({
        file: file.relativePath,
        startLine: blockStartLine,
        endLine,
        raw,
        normalized,
      });
    }
    currentLines = [];
  };

  for (let idx = startIndex; idx < lines.length; idx += 1) {
    const line = lines[idx] ?? '';
    if (line.trim() === '') {
      flush(idx);
      blockStartLine = idx + 2;
    } else {
      if (currentLines.length === 0) {
        blockStartLine = idx + 1;
      }
      currentLines.push(line);
    }
  }
  flush(lines.length);

  return blocks;
}

export function detectConflicts(discovery: DiscoveryResult): ConflictIssue[] {
  const issues: ConflictIssue[] = [];
  const projectRuleFiles = discovery.files.filter(
    (f) => f.scope === 'project' && RULE_KINDS.has(f.kind),
  );

  // 1. Package manager mismatches
  const pmOccurrences: ConflictOccurrence[] = [];
  const distinctManagers = new Set<string>();

  for (const file of projectRuleFiles) {
    const lines = file.content.split(/\r?\n/);
    const startIndex = getBodyStartLineIndex(file, lines);
    const seenManagersInFile = new Set<string>();

    for (let idx = startIndex; idx < lines.length; idx += 1) {
      const line = lines[idx] ?? '';
      for (const { manager, regex } of PACKAGE_MANAGER_PATTERNS) {
        if (!seenManagersInFile.has(manager) && regex.test(line)) {
          seenManagersInFile.add(manager);
          distinctManagers.add(manager);
          pmOccurrences.push({
            file: file.relativePath,
            line: idx + 1,
            detail: manager,
          });
        }
      }
    }
  }

  if (distinctManagers.size >= 2) {
    const list = Array.from(distinctManagers).sort().join(', ');
    issues.push({
      code: 'CONFLICT_PACKAGE_MANAGER',
      severity: 'warn',
      message: `Conflicting package managers referenced across rule files: ${list}.`,
      occurrences: pmOccurrences,
    });
  }

  // 2. Contradictory style directives
  for (const pair of DIRECTIVE_PAIRS) {
    const matchedSides = new Map<string, ConflictOccurrence[]>();

    for (const file of projectRuleFiles) {
      const lines = file.content.split(/\r?\n/);
      const startIndex = getBodyStartLineIndex(file, lines);

      for (let idx = startIndex; idx < lines.length; idx += 1) {
        const line = lines[idx] ?? '';
        for (const side of pair.sides) {
          if (side.regex.test(line)) {
            const list = matchedSides.get(side.label) ?? [];
            list.push({
              file: file.relativePath,
              line: idx + 1,
              detail: side.label,
            });
            matchedSides.set(side.label, list);
          }
        }
      }
    }

    if (matchedSides.size >= 2) {
      const labels = Array.from(matchedSides.keys()).join(' vs ');
      const occurrences = Array.from(matchedSides.values()).flat();
      issues.push({
        code: 'CONFLICT_DIRECTIVE',
        severity: 'warn',
        message: `Contradictory ${pair.topic} directives: ${labels}.`,
        occurrences,
      });
    }
  }

  // 3. Duplicate rule blocks across distinct files
  const blockMap = new Map<string, TextBlock[]>();
  for (const file of projectRuleFiles) {
    const blocks = extractBlocks(file);
    for (const block of blocks) {
      const list = blockMap.get(block.normalized) ?? [];
      list.push(block);
      blockMap.set(block.normalized, list);
    }
  }

  for (const group of blockMap.values()) {
    const distinctFiles = new Set(group.map((b) => b.file));
    if (distinctFiles.size < 2) {
      continue;
    }

    const first = group[0];
    if (!first) {
      continue;
    }
    const blockTokens = countExactTokens(first.raw);
    const wastedTokens = blockTokens * (group.length - 1);
    const preview = first.raw.slice(0, 72).replace(/\s+/g, ' ');

    issues.push({
      code: 'CONFLICT_DUPLICATE_BLOCK',
      severity: 'warn',
      message: `Duplicate rule block repeated across ${distinctFiles.size} files (~${wastedTokens} wasted tokens).`,
      occurrences: group.map((b) => ({
        file: b.file,
        line: b.startLine,
        endLine: b.endLine,
        detail: preview,
      })),
      wastedTokens,
    });
  }

  return issues;
}

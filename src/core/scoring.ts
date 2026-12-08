import type {
  ConflictIssue,
  DriftIssue,
  Grade,
  McpParseError,
  SecurityIssue,
  TokenAuditSummary,
  TopFix,
} from '../types.js';
import { formatTokens } from '../utils/ansi.js';

export interface ScorecardInput {
  tokens: TokenAuditSummary;
  drift: DriftIssue[];
  conflicts: ConflictIssue[];
  security: SecurityIssue[];
  mcpParseErrors: McpParseError[];
}

export function gradeFromScore(score: number): Grade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 55) return 'D';
  return 'F';
}

export function computeScorecard(input: ScorecardInput): {
  score: number;
  grade: Grade;
  topFixes: TopFix[];
} {
  let score = 100;

  const secretCount = input.security.filter((s) => s.code === 'SEC_HARDCODED_SECRET').length;
  const injectionCount = input.security.filter((s) => s.code === 'SEC_PROMPT_INJECTION').length;
  const unpinnedCount = input.security.filter((s) => s.code === 'SEC_UNPINNED_NPX').length;

  score -= secretCount * 20;
  score -= injectionCount * 20;
  score -= Math.min(15, unpinnedCount * 3);

  if (input.tokens.contextPercent >= 20) {
    score -= 20;
  } else if (input.tokens.contextPercent >= 10) {
    score -= 10;
  } else if (input.tokens.contextPercent >= 5) {
    score -= 5;
  }

  const oversizedFiles = input.tokens.files.filter((f) => f.oversized);
  score -= Math.min(16, oversizedFiles.length * 8);

  score -= Math.min(20, input.drift.length * 5);

  const directiveConflicts = input.conflicts.filter(
    (c) => c.code === 'CONFLICT_PACKAGE_MANAGER' || c.code === 'CONFLICT_DIRECTIVE',
  );
  const duplicateBlocks = input.conflicts.filter((c) => c.code === 'CONFLICT_DUPLICATE_BLOCK');

  score -= Math.min(16, directiveConflicts.length * 8);
  score -= Math.min(15, duplicateBlocks.length * 5);
  score -= input.mcpParseErrors.length * 10;

  if (secretCount > 0 || injectionCount > 0) {
    score = Math.min(score, 69);
  }

  score = Math.max(0, Math.min(100, score));
  const grade = gradeFromScore(score);

  const candidateFixes: TopFix[] = [];

  if (secretCount > 0) {
    const files = Array.from(
      new Set(
        input.security
          .filter((s) => s.code === 'SEC_HARDCODED_SECRET')
          .map((s) => s.file),
      ),
    ).join(', ');
    candidateFixes.push({
      priority: 'critical',
      title: `Extract ${secretCount} hardcoded secret${secretCount === 1 ? '' : 's'} to .env`,
      detail: `Replace raw tokens in ${files} with \${env:VAR_NAME} placeholders.`,
    });
  }

  if (injectionCount > 0) {
    const files = Array.from(
      new Set(
        input.security
          .filter((s) => s.code === 'SEC_PROMPT_INJECTION')
          .map((s) => s.file),
      ),
    ).join(', ');
    candidateFixes.push({
      priority: 'critical',
      title: `Review ${injectionCount} suspicious prompt-injection pattern${injectionCount === 1 ? '' : 's'}`,
      detail: `Inspect untrusted instructions in ${files} before running agents.`,
    });
  }

  if (input.tokens.mcpOverheadTokens >= 10_000) {
    const heaviest = input.tokens.mcpServers
      .filter((s) => !s.disabled && s.estimatedTokens > 0)
      .sort((a, b) => b.estimatedTokens - a.estimatedTokens)
      .slice(0, 2);
    const topNames = heaviest.map((s) => `${s.name} (~${formatTokens(s.estimatedTokens)})`).join(', ');
    const savings = heaviest.reduce((sum, s) => sum + s.estimatedTokens, 0);
    candidateFixes.push({
      priority: 'high',
      title: 'Trim always-on MCP servers with a minimal profile',
      detail: `Active MCPs burn ~${formatTokens(input.tokens.mcpOverheadTokens)} tokens/turn. Disable or profile ${topNames}.`,
      estimatedTokenSavings: savings,
    });
  }

  if (oversizedFiles.length > 0) {
    const savings = oversizedFiles.reduce((sum, f) => sum + Math.max(0, f.tokens - 1000), 0);
    const names = oversizedFiles.map((f) => f.relativePath).join(', ');
    candidateFixes.push({
      priority: 'high',
      title: `Split ${oversizedFiles.length} oversized always-on rule file${oversizedFiles.length === 1 ? '' : 's'}`,
      detail: `Move domain sections from ${names} into glob-scoped .mdc rules or on-demand skills.`,
      estimatedTokenSavings: savings,
    });
  }

  if (input.drift.length > 0) {
    const files = Array.from(new Set(input.drift.map((d) => d.file))).join(', ');
    candidateFixes.push({
      priority: 'medium',
      title: `Fix ${input.drift.length} stale rule reference${input.drift.length === 1 ? '' : 's'}`,
      detail: `Update or remove missing paths, scripts, and packages in ${files}.`,
    });
  }

  if (input.conflicts.length > 0) {
    const dupSavings = duplicateBlocks.reduce((sum, c) => sum + (c.wastedTokens ?? 0), 0);
    candidateFixes.push({
      priority: 'medium',
      title: `Resolve ${input.conflicts.length} rule conflict${input.conflicts.length === 1 ? '' : 's'} / duplicate${input.conflicts.length === 1 ? '' : 's'}`,
      detail:
        dupSavings > 0
          ? `Deduplicate repeated blocks (~${formatTokens(dupSavings)} wasted tokens) and align directives.`
          : 'Align conflicting directives across rule files.',
      estimatedTokenSavings: dupSavings > 0 ? dupSavings : undefined,
    });
  }

  if (unpinnedCount > 0) {
    const files = Array.from(
      new Set(
        input.security
          .filter((s) => s.code === 'SEC_UNPINNED_NPX')
          .map((s) => s.file),
      ),
    ).join(', ');
    candidateFixes.push({
      priority: 'medium',
      title: `Pin exact versions for ${unpinnedCount} npx MCP server${unpinnedCount === 1 ? '' : 's'}`,
      detail: `Add @<version> to unpinned npx packages in ${files}.`,
    });
  }

  return {
    score,
    grade,
    topFixes: candidateFixes.slice(0, 3),
  };
}

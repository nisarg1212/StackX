import { describe, expect, it } from 'vitest';
import { computeScorecard, gradeFromScore } from '../src/core/scoring.js';
import type { TokenAuditSummary } from '../src/types.js';

function baseTokens(overrides?: Partial<TokenAuditSummary>): TokenAuditSummary {
  return {
    encoding: 'cl100k_base',
    contextWindow: 200_000,
    alwaysOnRuleTokens: 100,
    skillMetadataTokens: 20,
    onDemandTokens: 100,
    mcpOverheadTokens: 500,
    totalStartupTokens: 620,
    contextPercent: 0.31,
    files: [],
    mcpServers: [],
    ...overrides,
  };
}

describe('gradeFromScore & computeScorecard', () => {
  it('maps score ranges to A-F grades accurately', () => {
    expect(gradeFromScore(100)).toBe('A');
    expect(gradeFromScore(90)).toBe('A');
    expect(gradeFromScore(85)).toBe('B');
    expect(gradeFromScore(75)).toBe('C');
    expect(gradeFromScore(60)).toBe('D');
    expect(gradeFromScore(40)).toBe('F');
  });

  it('caps score at 69 (Grade D) when a hardcoded secret or prompt injection is present', () => {
    const result = computeScorecard({
      tokens: baseTokens(),
      drift: [],
      conflicts: [],
      security: [
        {
          code: 'SEC_HARDCODED_SECRET',
          severity: 'error',
          file: '.mcp.json',
          line: 4,
          category: 'API secret key',
          redactedMatch: 'sk-st****7890',
          message: 'Hardcoded secret detected.',
        },
      ],
      mcpParseErrors: [],
    });

    expect(result.score).toBeLessThanOrEqual(69);
    expect(['D', 'F']).toContain(result.grade);
    expect(result.topFixes[0]?.priority).toBe('critical');
  });

  it('orders topFixes by priority and caps at 3 items', () => {
    const result = computeScorecard({
      tokens: baseTokens({
        mcpOverheadTokens: 20_000,
        contextPercent: 12,
        mcpServers: [
          {
            name: 'github',
            sourceFile: '.mcp.json',
            scope: 'project',
            transport: 'stdio',
            envKeys: [],
            disabled: false,
            estimatedTools: 26,
            estimatedTokens: 9100,
            estimationSource: 'known-catalog',
          },
          {
            name: 'playwright',
            sourceFile: '.mcp.json',
            scope: 'project',
            transport: 'stdio',
            envKeys: [],
            disabled: false,
            estimatedTools: 22,
            estimatedTokens: 7700,
            estimationSource: 'known-catalog',
          },
        ],
        files: [
          {
            relativePath: '.cursorrules',
            kind: 'cursorrules',
            scope: 'project',
            loadMode: 'always-on',
            tokens: 2000,
            alwaysOnTokens: 2000,
            sizeBytes: 8000,
            oversized: true,
          },
        ],
      }),
      drift: [
        {
          code: 'DRIFT_MISSING_FILE',
          severity: 'warn',
          file: 'CLAUDE.md',
          line: 3,
          reference: 'src/missing.ts',
          message: 'Missing file',
        },
      ],
      conflicts: [],
      security: [
        {
          code: 'SEC_HARDCODED_SECRET',
          severity: 'error',
          file: '.mcp.json',
          line: 2,
          category: 'API secret key',
          redactedMatch: 'sk-st****7890',
          message: 'Secret',
        },
      ],
      mcpParseErrors: [],
    });

    expect(result.topFixes).toHaveLength(3);
    expect(result.topFixes[0]?.priority).toBe('critical');
    expect(result.topFixes[1]?.priority).toBe('high');
    expect(result.topFixes[2]?.priority).toBe('high');
  });
});

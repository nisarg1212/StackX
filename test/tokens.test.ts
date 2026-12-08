import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverConfigs } from '../src/core/discovery.js';
import { auditTokens, countExactTokens } from '../src/core/tokens.js';

const CLEAN_REPO = path.resolve('test/fixtures/clean-repo');
const BLOATED_REPO = path.resolve('test/fixtures/bloated-repo');

describe('countExactTokens', () => {
  it('returns 0 for empty string and exact cl100k_base count for sample text', () => {
    expect(countExactTokens('')).toBe(0);
    expect(countExactTokens('hello world')).toBe(2);
  });
});

describe('auditTokens', () => {
  it('audits clean-repo with low startup overhead and no oversized files', async () => {
    const discovery = await discoverConfigs({
      rootDir: CLEAN_REPO,
      includeUserConfig: false,
    });
    const { summary, mcpErrors } = auditTokens(discovery);

    expect(mcpErrors).toHaveLength(0);
    expect(summary.totalStartupTokens).toBeLessThan(2000);
    expect(summary.contextPercent).toBeLessThan(1);
    expect(summary.files.some((f) => f.oversized)).toBe(false);

    const context7 = summary.mcpServers.find((s) => s.name === 'context7');
    expect(context7).toBeDefined();
    expect(context7?.estimatedTokens).toBe(750);
    expect(context7?.estimationSource).toBe('known-catalog');
  });

  it('audits bloated-repo with oversized .cursorrules, ignored disabled slack, and high startup overhead', async () => {
    const discovery = await discoverConfigs({
      rootDir: BLOATED_REPO,
      includeUserConfig: false,
    });
    const { summary, mcpErrors } = auditTokens(discovery);

    expect(mcpErrors).toHaveLength(0);

    const cursorrules = summary.files.find((f) => f.relativePath === '.cursorrules');
    expect(cursorrules).toBeDefined();
    expect(cursorrules?.tokens).toBeGreaterThan(1500);
    expect(cursorrules?.oversized).toBe(true);

    const slack = summary.mcpServers.find((s) => s.name === 'slack');
    expect(slack).toBeDefined();
    expect(slack?.disabled).toBe(true);
    expect(slack?.estimatedTokens).toBe(0);

    expect(summary.totalStartupTokens).toBeGreaterThan(35000);
    expect(summary.contextPercent).toBeGreaterThan(17);
  });
});

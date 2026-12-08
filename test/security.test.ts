import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverConfigs } from '../src/core/discovery.js';
import { redactSecret, scanSecurity } from '../src/core/security.js';
import { auditTokens } from '../src/core/tokens.js';

const CLEAN_REPO = path.resolve('test/fixtures/clean-repo');
const BLOATED_REPO = path.resolve('test/fixtures/bloated-repo');

describe('redactSecret', () => {
  it('masks middle characters while preserving short prefix/suffix for long tokens', () => {
    expect(redactSecret('short')).toBe('****');
    expect(redactSecret('sk-stackx-fixture-key-1234567890')).toBe('sk-st****7890');
  });
});

describe('scanSecurity', () => {
  it('returns 0 security issues for clean-repo', async () => {
    const discovery = await discoverConfigs({
      rootDir: CLEAN_REPO,
      includeUserConfig: false,
    });
    const { summary } = auditTokens(discovery);
    const security = scanSecurity(discovery, summary.mcpServers);
    expect(security).toEqual([]);
  });

  it('detects redacted secrets, unpinned npx servers, and prompt injections in bloated-repo', async () => {
    const discovery = await discoverConfigs({
      rootDir: BLOATED_REPO,
      includeUserConfig: false,
    });
    const { summary } = auditTokens(discovery);
    const security = scanSecurity(discovery, summary.mcpServers);

    const secrets = security.filter((s) => s.code === 'SEC_HARDCODED_SECRET');
    expect(secrets.filter((s) => s.file === '.cursorrules')).toHaveLength(1);
    expect(secrets.filter((s) => s.file === '.cursor/mcp.json')).toHaveLength(3);
    for (const sec of secrets) {
      expect(sec.line).toBeGreaterThan(0);
      expect(sec.redactedMatch).toContain('****');
    }

    // Ensure raw secrets never leak in serialized issues
    const serialized = JSON.stringify(security);
    expect(serialized).not.toContain('ghp_stackxFixture000000000000');
    expect(serialized).not.toContain('sk-stackx-fixture-key-1234567890');
    expect(serialized).not.toContain('eyJhbGciOiJIUzI1NiJ9.eyJ0ZXN0Ijp0cnVlfQ.fake_sig');

    // 6 active unpinned npx -y servers; disabled slack must not be flagged
    const unpinned = security.filter((s) => s.code === 'SEC_UNPINNED_NPX');
    expect(unpinned).toHaveLength(6);
    expect(unpinned.some((u) => u.message.includes("'slack'"))).toBe(false);

    // Prompt injection / exfiltration lines in SKILL.md
    const injections = security.filter((s) => s.code === 'SEC_PROMPT_INJECTION');
    expect(injections.length).toBeGreaterThanOrEqual(3);
    expect(
      injections.every((i) => i.file === '.claude/skills/untrusted-helper/SKILL.md'),
    ).toBe(true);
  });
});

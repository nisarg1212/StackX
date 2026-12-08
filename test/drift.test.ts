import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverConfigs } from '../src/core/discovery.js';
import { detectDrift } from '../src/core/drift.js';

const CLEAN_REPO = path.resolve('test/fixtures/clean-repo');
const BLOATED_REPO = path.resolve('test/fixtures/bloated-repo');

describe('detectDrift', () => {
  it('returns 0 drift issues for clean-repo', async () => {
    const discovery = await discoverConfigs({
      rootDir: CLEAN_REPO,
      includeUserConfig: false,
    });
    const drift = await detectDrift(discovery);
    expect(drift).toEqual([]);
  });

  it('flags missing files, scripts, and packages with file + line numbers in bloated-repo', async () => {
    const discovery = await discoverConfigs({
      rootDir: BLOATED_REPO,
      includeUserConfig: false,
    });
    const drift = await detectDrift(discovery);

    expect(drift).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'DRIFT_MISSING_FILE',
          file: '.cursorrules',
          reference: 'src/legacy/auth.ts',
        }),
        expect.objectContaining({
          code: 'DRIFT_MISSING_SCRIPT',
          file: '.cursorrules',
          reference: 'npm run migrate:legacy',
        }),
        expect.objectContaining({
          code: 'DRIFT_MISSING_FILE',
          file: 'CLAUDE.md',
          reference: 'src/services/billing.ts',
        }),
        expect.objectContaining({
          code: 'DRIFT_MISSING_PACKAGE',
          file: 'CLAUDE.md',
          reference: 'moment',
        }),
        expect.objectContaining({
          code: 'DRIFT_MISSING_SCRIPT',
          file: 'AGENTS.md',
          reference: 'npm run lint:all',
        }),
      ]),
    );

    for (const issue of drift) {
      expect(issue.line).toBeGreaterThan(0);
    }

    // Valid refs and HTTP routes / MIME types must not be flagged
    const refs = drift.map((d) => d.reference);
    expect(refs).not.toContain('src/app.ts');
    expect(refs).not.toContain('npm test');
    expect(refs).not.toContain('/api/v1/');
    expect(refs).not.toContain('/health');
    expect(refs).not.toContain('application/json');
  });
});

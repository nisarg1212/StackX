import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectConflicts } from '../src/core/conflicts.js';
import { discoverConfigs } from '../src/core/discovery.js';

const CLEAN_REPO = path.resolve('test/fixtures/clean-repo');
const BLOATED_REPO = path.resolve('test/fixtures/bloated-repo');

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('detectConflicts', () => {
  it('returns 0 conflicts for clean-repo', async () => {
    const discovery = await discoverConfigs({
      rootDir: CLEAN_REPO,
      includeUserConfig: false,
    });
    const conflicts = detectConflicts(discovery);
    expect(conflicts).toEqual([]);
  });

  it('detects package manager mismatch and duplicate rule block in bloated-repo', async () => {
    const discovery = await discoverConfigs({
      rootDir: BLOATED_REPO,
      includeUserConfig: false,
    });
    const conflicts = detectConflicts(discovery);

    const pmConflict = conflicts.find((c) => c.code === 'CONFLICT_PACKAGE_MANAGER');
    expect(pmConflict).toBeDefined();
    const managers = new Set(pmConflict?.occurrences.map((o) => o.detail));
    expect(managers).toEqual(new Set(['npm', 'pnpm', 'yarn']));

    const dupConflict = conflicts.find((c) => c.code === 'CONFLICT_DUPLICATE_BLOCK');
    expect(dupConflict).toBeDefined();
    expect(dupConflict?.wastedTokens).toBeGreaterThan(50);
    const dupFiles = new Set(dupConflict?.occurrences.map((o) => o.file));
    expect(dupFiles).toEqual(new Set(['.cursorrules', 'CLAUDE.md']));
  });

  it('detects contradictory style directives across rule files', async () => {
    const dir = await makeTempDir('stackx-conflict-');
    await fs.writeFile(path.join(dir, 'CLAUDE.md'), '# Style\nUse 2 spaces for indentation.\n', 'utf8');
    await fs.writeFile(path.join(dir, 'AGENTS.md'), '# Style\nIndent with 4 spaces everywhere.\n', 'utf8');

    const discovery = await discoverConfigs({
      rootDir: dir,
      includeUserConfig: false,
    });
    const conflicts = detectConflicts(discovery);

    const directiveConflict = conflicts.find((c) => c.code === 'CONFLICT_DIRECTIVE');
    expect(directiveConflict).toBeDefined();
    expect(directiveConflict?.message).toContain('indentation');
    expect(directiveConflict?.occurrences).toHaveLength(2);
  });
});

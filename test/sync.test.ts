import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runSync, STACKX_SYNC_MARKER } from '../src/commands/sync.js';

const CLEAN_REPO = path.resolve('test/fixtures/clean-repo');

const tempDirs: string[] = [];

async function copyFixture(sourceDir: string, prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  await fs.cp(sourceDir, dir, { recursive: true });
  return dir;
}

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

describe('stackx sync', () => {
  it('syncs from CLAUDE.md to AGENTS.md and stackx-synced.mdc idempotently', async () => {
    const dir = await copyFixture(CLEAN_REPO, 'stackx-sync-clean-');

    const first = await runSync({ targetDir: dir });
    expect(first.sourceFile).toBe('CLAUDE.md');
    expect(first.actions).toEqual([
      expect.objectContaining({ relativePath: 'AGENTS.md', status: 'created' }),
      expect.objectContaining({
        relativePath: '.cursor/rules/stackx-synced.mdc',
        status: 'created',
      }),
    ]);

    const agentsContent = await fs.readFile(path.join(dir, 'AGENTS.md'), 'utf8');
    expect(agentsContent).toContain(STACKX_SYNC_MARKER);
    expect(agentsContent).toContain('# Clean Fixture App');

    const mdcContent = await fs.readFile(
      path.join(dir, '.cursor', 'rules', 'stackx-synced.mdc'),
      'utf8',
    );
    expect(mdcContent).toContain('alwaysApply: true');
    expect(mdcContent).toContain(STACKX_SYNC_MARKER);

    // Second run is unchanged
    const second = await runSync({ targetDir: dir });
    expect(second.actions.every((a) => a.status === 'unchanged')).toBe(true);

    // Editing CLAUDE.md updates synced targets
    await fs.appendFile(path.join(dir, 'CLAUDE.md'), '\n- Always run `pnpm lint`.\n', 'utf8');
    const third = await runSync({ targetDir: dir });
    expect(third.actions.every((a) => a.status === 'updated')).toBe(true);
  });

  it('respects --dry-run and protects hand-written target files unless --force is passed', async () => {
    const dir = await copyFixture(CLEAN_REPO, 'stackx-sync-guard-');
    await fs.writeFile(path.join(dir, 'AGENTS.md'), '# Custom Hand-Written Agents\n', 'utf8');

    const dry = await runSync({ targetDir: dir, dryRun: true });
    expect(dry.dryRun).toBe(true);
    await expect(
      fs.access(path.join(dir, '.cursor', 'rules', 'stackx-synced.mdc')),
    ).rejects.toThrow();

    const guarded = await runSync({ targetDir: dir });
    expect(guarded.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relativePath: 'AGENTS.md', status: 'skipped' }),
        expect.objectContaining({
          relativePath: '.cursor/rules/stackx-synced.mdc',
          status: 'created',
        }),
      ]),
    );

    const forced = await runSync({ targetDir: dir, force: true });
    expect(forced.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relativePath: 'AGENTS.md', status: 'updated' }),
      ]),
    );
  });

  it('supports explicit --from AGENTS.md source', async () => {
    const dir = await makeTempDir('stackx-sync-from-');
    await fs.writeFile(path.join(dir, 'AGENTS.md'), '# Agent Rules\nUse pnpm test.\n', 'utf8');

    const res = await runSync({ targetDir: dir, from: 'AGENTS.md' });
    expect(res.sourceFile).toBe('AGENTS.md');
    expect(res.actions).toEqual([
      expect.objectContaining({ relativePath: 'CLAUDE.md', status: 'created' }),
      expect.objectContaining({
        relativePath: '.cursor/rules/stackx-synced.mdc',
        status: 'created',
      }),
    ]);
  });
});

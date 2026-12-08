import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { listProfiles, runUse, saveProfile } from '../src/commands/use.js';

const execFileAsync = promisify(execFile);

const BLOATED_REPO = path.resolve('test/fixtures/bloated-repo');

const tempDirs: string[] = [];

async function copyFixture(sourceDir: string, prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  await fs.cp(sourceDir, dir, { recursive: true });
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

describe('stackx use (MCP Profile Switcher)', () => {
  it('auto-snapshots MCP configs and switches between minimal, custom, and full profiles with backups', async () => {
    const dir = await copyFixture(BLOATED_REPO, 'stackx-use-');
    const originalMcp = await fs.readFile(path.join(dir, '.cursor', 'mcp.json'), 'utf8');

    const list1 = await listProfiles({ targetDir: dir });
    expect(list1.initialized).toBe(true);
    expect(list1.activeProfile).toBe('full');
    const fullSummary = list1.profiles.find((p) => p.name === 'full');
    const minimalSummary = list1.profiles.find((p) => p.name === 'minimal');
    expect(fullSummary?.estimatedTokens).toBe(38850);
    expect(minimalSummary?.estimatedTokens).toBe(0);

    // Switch to minimal
    const minimalRes = await runUse({ targetDir: dir, profile: 'minimal' });
    expect(minimalRes.previousProfile).toBe('full');
    expect(minimalRes.activeProfile).toBe('minimal');
    expect(minimalRes.afterTokens).toBe(0);
    expect(minimalRes.savedTokens).toBe(38850);

    const minimalMcp = JSON.parse(
      await fs.readFile(path.join(dir, '.cursor', 'mcp.json'), 'utf8'),
    );
    expect(minimalMcp.mcpServers).toEqual({});

    // Backup exists
    const backupFile = path.join(minimalRes.backupDir, '.cursor', 'mcp.json');
    expect(await fs.readFile(backupFile, 'utf8')).toBe(originalMcp);

    // Save custom profile 'backend'
    const saved = await saveProfile({
      targetDir: dir,
      name: 'backend',
      servers: ['postgres', 'supabase'],
    });
    expect(saved.profile.serverCount).toBe(2);
    expect(saved.profile.estimatedTokens).toBe(9100);

    const backendRes = await runUse({ targetDir: dir, profile: 'backend' });
    expect(backendRes.activeServerCount).toBe(2);
    expect(backendRes.afterTokens).toBe(9100);
    const backendMcp = JSON.parse(
      await fs.readFile(path.join(dir, '.cursor', 'mcp.json'), 'utf8'),
    );
    expect(Object.keys(backendMcp.mcpServers).sort()).toEqual(['postgres', 'supabase']);

    // Restore full
    const fullRes = await runUse({ targetDir: dir, profile: 'full' });
    expect(fullRes.afterTokens).toBe(38850);
    const restoredMcp = JSON.parse(
      await fs.readFile(path.join(dir, '.cursor', 'mcp.json'), 'utf8'),
    );
    expect(Object.keys(restoredMcp.mcpServers)).toEqual(
      Object.keys(JSON.parse(originalMcp).mcpServers),
    );
    expect(restoredMcp.mcpServers.slack.disabled).toBe(true);
  });

  it('throws on unknown profile name', async () => {
    const dir = await copyFixture(BLOATED_REPO, 'stackx-use-err-');
    await expect(runUse({ targetDir: dir, profile: 'nonexistent' })).rejects.toThrow(
      /Unknown MCP profile/,
    );
  });

  it('executes stackx use --list and stackx use minimal via built CLI', async () => {
    const dir = await copyFixture(BLOATED_REPO, 'stackx-use-cli-');
    const cliPath = path.resolve('dist/cli.js');

    const { stdout: listOut } = await execFileAsync(process.execPath, [
      cliPath,
      'use',
      '--list',
      dir,
      '--json',
    ]);
    const parsedList = JSON.parse(listOut);
    expect(parsedList.activeProfile).toBe('full');

    const { stdout: useOut } = await execFileAsync(process.execPath, [
      cliPath,
      'use',
      'minimal',
      dir,
      '--json',
    ]);
    const parsedUse = JSON.parse(useOut);
    expect(parsedUse.activeProfile).toBe('minimal');
    expect(parsedUse.savedTokens).toBe(38850);
  });
});

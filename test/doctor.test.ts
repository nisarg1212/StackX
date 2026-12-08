import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { formatDoctorReport, runDoctor } from '../src/commands/doctor.js';

const execFileAsync = promisify(execFile);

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

describe('runDoctor & formatDoctorReport', () => {
  it('returns Grade A for clean-repo and Grade F with full diagnostics for bloated-repo', async () => {
    const cleanReport = await runDoctor({
      targetDir: CLEAN_REPO,
      includeUserConfig: false,
    });
    expect(cleanReport.discoveredCount).toBe(4);
    expect(cleanReport.grade).toBe('A');
    expect(cleanReport.score).toBeGreaterThanOrEqual(95);
    expect(cleanReport.drift).toEqual([]);
    expect(cleanReport.conflicts).toEqual([]);
    expect(cleanReport.security).toEqual([]);
    expect(cleanReport.warnings).toHaveLength(0);

    const bloatedReport = await runDoctor({
      targetDir: BLOATED_REPO,
      includeUserConfig: false,
    });
    expect(bloatedReport.discoveredCount).toBe(8);
    expect(bloatedReport.grade).toBe('F');
    expect(bloatedReport.drift.length).toBeGreaterThanOrEqual(5);
    expect(bloatedReport.conflicts.length).toBeGreaterThanOrEqual(2);
    expect(bloatedReport.security.length).toBeGreaterThanOrEqual(10);
    expect(bloatedReport.topFixes).toHaveLength(3);
    expect(bloatedReport.warnings.some((w) => w.code === 'OVERSIZED_RULE')).toBe(true);
    expect(bloatedReport.warnings.some((w) => w.code === 'HIGH_CONTEXT_OVERHEAD')).toBe(true);

    const rendered = formatDoctorReport(bloatedReport, { useColor: false });
    expect(rendered).toContain('stackx doctor v0.1.0');
    expect(rendered).toContain('Grade F');
    expect(rendered).toContain('Rule Drift');
    expect(rendered).toContain('Conflicts & Duplicates');
    expect(rendered).toContain('Security');
    expect(rendered).toContain('Top Fixes');
    expect(rendered).toContain('stackxapp.com');
    expect(rendered).toContain('.cursorrules');
    expect(rendered).toContain('[OVERSIZED >1,500]');
    expect(rendered).not.toContain('\u001b[');
  });

  it('emits NO_CONFIG_FOUND for an empty directory', async () => {
    const emptyDir = await makeTempDir('stackx-empty-');
    const report = await runDoctor({
      targetDir: emptyDir,
      includeUserConfig: false,
    });

    expect(report.discoveredCount).toBe(0);
    expect(report.warnings.some((w) => w.code === 'NO_CONFIG_FOUND')).toBe(true);
  });

  it('executes built CLI with --project-only --json and returns valid JSON without raw secrets', async () => {
    const cliPath = path.resolve('dist/cli.js');
    const { stdout } = await execFileAsync(process.execPath, [
      cliPath,
      'doctor',
      BLOATED_REPO,
      '--project-only',
      '--json',
    ]);

    const parsed = JSON.parse(stdout);
    expect(parsed.version).toBe('0.1.0');
    expect(parsed.scannedUserConfig).toBe(false);
    expect(parsed.grade).toBe('F');
    expect(typeof parsed.score).toBe('number');
    expect(parsed.discoveredCount).toBe(8);
    expect(parsed.tokens.totalStartupTokens).toBeGreaterThan(35000);
    expect(Array.isArray(parsed.drift)).toBe(true);
    expect(Array.isArray(parsed.conflicts)).toBe(true);
    expect(Array.isArray(parsed.security)).toBe(true);
    expect(Array.isArray(parsed.topFixes)).toBe(true);

    expect(stdout).not.toContain('ghp_stackxFixture000000000000');
    expect(stdout).not.toContain('sk-stackx-fixture-key-1234567890');
    expect(stdout).not.toContain('eyJhbGciOiJIUzI1NiJ9.eyJ0ZXN0Ijp0cnVlfQ.fake_sig');
  });
});

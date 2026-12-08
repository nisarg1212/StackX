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
  it('returns clean report for clean-repo and bloated warnings for bloated-repo', async () => {
    const cleanReport = await runDoctor({
      targetDir: CLEAN_REPO,
      includeUserConfig: false,
    });
    expect(cleanReport.discoveredCount).toBe(4);
    expect(cleanReport.warnings).toHaveLength(0);

    const bloatedReport = await runDoctor({
      targetDir: BLOATED_REPO,
      includeUserConfig: false,
    });
    expect(bloatedReport.discoveredCount).toBe(8);
    expect(bloatedReport.warnings.some((w) => w.code === 'OVERSIZED_RULE')).toBe(true);
    expect(bloatedReport.warnings.some((w) => w.code === 'HIGH_CONTEXT_OVERHEAD')).toBe(true);

    const rendered = formatDoctorReport(bloatedReport, { useColor: false });
    expect(rendered).toContain('stackx doctor v0.1.0');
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

  it('executes built CLI with --project-only --json and returns valid JSON', async () => {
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
    expect(parsed.discoveredCount).toBe(8);
    expect(parsed.tokens.totalStartupTokens).toBeGreaterThan(35000);
  });
});

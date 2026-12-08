import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { runDoctor } from '../src/commands/doctor.js';
import { applyDoctorFixes, formatFixPreview, planDoctorFixes } from '../src/core/fixer.js';

const execFileAsync = promisify(execFile);

const CLEAN_REPO = path.resolve('test/fixtures/clean-repo');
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

describe('doctor --fix (planDoctorFixes & applyDoctorFixes)', () => {
  it('plans 0 edits for clean-repo', async () => {
    const dir = await copyFixture(CLEAN_REPO, 'stackx-fix-clean-');
    const plan = await planDoctorFixes({ targetDir: dir });

    expect(plan.edits).toHaveLength(0);
    expect(plan.extractedSecretsCount).toBe(0);
    expect(plan.removedDuplicateBlocksCount).toBe(0);
  });

  it('extracts MCP secrets to .env.example and removes duplicate rule blocks safely on bloated-repo copy', async () => {
    const dir = await copyFixture(BLOATED_REPO, 'stackx-fix-bloated-');
    const plan = await planDoctorFixes({ targetDir: dir });

    expect(plan.extractedSecretsCount).toBe(3);
    expect(plan.removedDuplicateBlocksCount).toBe(1);
    expect(plan.envVarsAdded).toEqual([
      'GITHUB_PERSONAL_ACCESS_TOKEN',
      'SUPABASE_ACCESS_TOKEN',
      'OPENAPI_MCP_HEADERS',
    ]);

    const preview = formatFixPreview(plan, { useColor: false });
    expect(preview).toContain('.cursor/mcp.json');
    expect(preview).toContain('.env.example');
    expect(preview).toContain('.cursorrules');
    // Preview must never leak raw secrets
    expect(preview).not.toContain('ghp_stackxFixture000000000000');
    expect(preview).not.toContain('sk-stackx-fixture-key-1234567890');
    expect(preview).not.toContain('eyJhbGciOiJIUzI1NiJ9.eyJ0ZXN0Ijp0cnVlfQ.fake_sig');

    const { appliedFiles } = await applyDoctorFixes(plan);
    expect(appliedFiles).toContain('.cursor/mcp.json');
    expect(appliedFiles).toContain('.env.example');
    expect(appliedFiles).toContain('.cursorrules');

    const envExample = await fs.readFile(path.join(dir, '.env.example'), 'utf8');
    expect(envExample).toContain('GITHUB_PERSONAL_ACCESS_TOKEN=replace_me');
    expect(envExample).toContain('SUPABASE_ACCESS_TOKEN=replace_me');
    expect(envExample).toContain('OPENAPI_MCP_HEADERS=replace_me');
    expect(envExample).not.toContain('ghp_stackxFixture000000000000');
    expect(envExample).not.toContain('sk-stackx-fixture-key-1234567890');

    const mcpJson = await fs.readFile(path.join(dir, '.cursor', 'mcp.json'), 'utf8');
    expect(mcpJson).toContain('${env:GITHUB_PERSONAL_ACCESS_TOKEN}');
    expect(mcpJson).toContain('${env:SUPABASE_ACCESS_TOKEN}');
    expect(mcpJson).toContain('${env:OPENAPI_MCP_HEADERS}');

    const claudeMd = await fs.readFile(path.join(dir, 'CLAUDE.md'), 'utf8');
    expect(claudeMd).toContain('Duplicate Architecture Rules');

    const afterReport = await runDoctor({ targetDir: dir, includeUserConfig: false });
    expect(
      afterReport.security.filter(
        (s) => s.code === 'SEC_HARDCODED_SECRET' && s.file === '.cursor/mcp.json',
      ),
    ).toHaveLength(0);
    expect(
      afterReport.conflicts.filter((c) => c.code === 'CONFLICT_DUPLICATE_BLOCK'),
    ).toHaveLength(0);
  });

  it('supports --fix --dry-run and --fix --yes via built CLI', async () => {
    const dir = await copyFixture(BLOATED_REPO, 'stackx-fix-cli-');
    const cliPath = path.resolve('dist/cli.js');

    await execFileAsync(process.execPath, [
      cliPath,
      'doctor',
      dir,
      '--project-only',
      '--fix',
      '--dry-run',
      '--no-color',
    ]);

    // .env.example must not exist after --dry-run
    await expect(fs.access(path.join(dir, '.env.example'))).rejects.toThrow();

    await execFileAsync(process.execPath, [
      cliPath,
      'doctor',
      dir,
      '--project-only',
      '--fix',
      '--yes',
      '--no-color',
    ]);

    const envExample = await fs.readFile(path.join(dir, '.env.example'), 'utf8');
    expect(envExample).toContain('GITHUB_PERSONAL_ACCESS_TOKEN=replace_me');
  });
});

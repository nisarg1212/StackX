import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverConfigs } from '../src/core/discovery.js';
import { classifyMdcLoadMode, parseFrontmatter } from '../src/core/mdc.js';

const FIXTURES_DIR = path.resolve('test/fixtures');
const CLEAN_REPO = path.join(FIXTURES_DIR, 'clean-repo');
const BLOATED_REPO = path.join(FIXTURES_DIR, 'bloated-repo');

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

describe('MDC frontmatter parsing & classification', () => {
  it('classifies alwaysApply, globs, description, and missing frontmatter', () => {
    const always = parseFrontmatter('---\nalwaysApply: true\n---\n# Body');
    expect(always.frontmatter?.alwaysApply).toBe(true);
    expect(classifyMdcLoadMode(always.frontmatter)).toBe('always-on');

    const conditional = parseFrontmatter('---\nglobs: ["*.ts", "*.tsx"]\nalwaysApply: false\n---\n# Body');
    expect(conditional.frontmatter?.globs).toEqual(['*.ts', '*.tsx']);
    expect(classifyMdcLoadMode(conditional.frontmatter)).toBe('conditional');

    const onDemand = parseFrontmatter('---\ndescription: Use when writing migrations\n---\n# Body');
    expect(onDemand.frontmatter?.description).toBe('Use when writing migrations');
    expect(classifyMdcLoadMode(onDemand.frontmatter)).toBe('on-demand');

    const missing = parseFrontmatter('# Plain rule without frontmatter');
    expect(missing.frontmatter).toBeUndefined();
    expect(classifyMdcLoadMode(missing.frontmatter)).toBe('always-on');
  });
});

describe('discoverConfigs', () => {
  it('discovers expected files in clean-repo with includeUserConfig: false', async () => {
    const result = await discoverConfigs({
      rootDir: CLEAN_REPO,
      includeUserConfig: false,
    });

    const relPaths = result.files.map((f) => f.relativePath);
    expect(relPaths).toEqual([
      '.claude/skills/release/SKILL.md',
      '.cursor/rules/typescript.mdc',
      '.mcp.json',
      'CLAUDE.md',
    ]);
    expect(result.mcpConfigParseErrors).toHaveLength(0);

    const skill = result.files.find((f) => f.kind === 'claude-skill');
    expect(skill?.loadMode).toBe('on-demand');
    expect(skill?.frontmatter?.name).toBe('release');

    const mdc = result.files.find((f) => f.kind === 'cursor-mdc');
    expect(mdc?.loadMode).toBe('conditional');
  });

  it('discovers expected files in bloated-repo with includeUserConfig: false', async () => {
    const result = await discoverConfigs({
      rootDir: BLOATED_REPO,
      includeUserConfig: false,
    });

    const relPaths = result.files.map((f) => f.relativePath);
    expect(relPaths).toEqual([
      '.claude/settings.json',
      '.claude/skills/untrusted-helper/SKILL.md',
      '.cursor/mcp.json',
      '.cursor/rules/always-style.mdc',
      '.cursor/rules/api.mdc',
      '.cursorrules',
      'AGENTS.md',
      'CLAUDE.md',
    ]);

    const alwaysMdc = result.files.find((f) => f.relativePath === '.cursor/rules/always-style.mdc');
    expect(alwaysMdc?.loadMode).toBe('always-on');

    const apiMdc = result.files.find((f) => f.relativePath === '.cursor/rules/api.mdc');
    expect(apiMdc?.loadMode).toBe('conditional');
  });

  it('discovers user-level configs and ~/.claude.json only when mcpServers are present', async () => {
    const projectDir = await makeTempDir('stackx-proj-');
    const homeWithMcp = await makeTempDir('stackx-home-mcp-');
    const homeWithoutMcp = await makeTempDir('stackx-home-nomcp-');

    await fs.mkdir(path.join(homeWithMcp, '.claude'), { recursive: true });
    await fs.writeFile(path.join(homeWithMcp, '.claude', 'CLAUDE.md'), '# Global Claude', 'utf8');
    await fs.writeFile(
      path.join(homeWithMcp, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          context7: { command: 'npx', args: ['-y', '@upstash/context7-mcp@1.0.14'] },
        },
      }),
      'utf8',
    );

    const resWithMcp = await discoverConfigs({
      rootDir: projectDir,
      includeUserConfig: true,
      homeDir: homeWithMcp,
    });
    expect(resWithMcp.files.map((f) => f.relativePath)).toEqual([
      '~/.claude.json',
      '~/.claude/CLAUDE.md',
    ]);

    await fs.writeFile(
      path.join(homeWithoutMcp, '.claude.json'),
      JSON.stringify({ numStartups: 5 }),
      'utf8',
    );

    const resWithoutMcp = await discoverConfigs({
      rootDir: projectDir,
      includeUserConfig: true,
      homeDir: homeWithoutMcp,
    });
    expect(resWithoutMcp.files).toHaveLength(0);
  });

  it('skips node_modules and records malformed ~/.claude.json without throwing', async () => {
    const projectDir = await makeTempDir('stackx-skip-');
    const homeDir = await makeTempDir('stackx-badjson-');

    await fs.mkdir(path.join(projectDir, 'node_modules', 'some-pkg'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'node_modules', 'some-pkg', 'CLAUDE.md'),
      '# Should be ignored',
      'utf8',
    );
    await fs.writeFile(path.join(homeDir, '.claude.json'), '{ invalid json', 'utf8');

    const result = await discoverConfigs({
      rootDir: projectDir,
      includeUserConfig: true,
      homeDir,
    });

    expect(result.files).toHaveLength(0);
    expect(result.mcpConfigParseErrors).toHaveLength(1);
    expect(result.mcpConfigParseErrors[0]?.file).toBe('~/.claude.json');
  });
});

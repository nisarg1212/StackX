import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type {
  ConfigKind,
  ConfigScope,
  DiscoveredFile,
  DiscoveryResult,
  LoadMode,
  McpParseError,
} from '../types.js';
import { classifyMdcLoadMode, parseFrontmatter } from './mdc.js';

export interface DiscoverOptions {
  rootDir: string;
  includeUserConfig?: boolean;
  homeDir?: string;
  maxDepth?: number;
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.turbo',
  'coverage',
  '.cache',
  'vendor',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.kilo',
]);

export function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

export function normalizeComparablePath(p: string): string {
  const resolved = toPosixPath(path.resolve(p)).replace(/\/+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

async function readTextIfFile(filePath: string): Promise<{ content: string; sizeBytes: number } | null> {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) {
      return null;
    }
    const content = await fs.readFile(filePath, 'utf8');
    return { content, sizeBytes: stat.size };
  } catch {
    return null;
  }
}

async function walkDirectory(
  dir: string,
  maxDepth: number,
  onFile: (fullPath: string, entryName: string, depth: number) => Promise<void>,
  depth = 0,
): Promise<void> {
  if (depth > maxDepth) {
    return;
  }

  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) {
        continue;
      }
      await walkDirectory(fullPath, maxDepth, onFile, depth + 1);
    } else if (entry.isFile()) {
      await onFile(fullPath, entry.name, depth);
    }
  }
}

function buildDiscoveredFile(
  filePath: string,
  relativePath: string,
  kind: ConfigKind,
  scope: ConfigScope,
  loadMode: LoadMode,
  content: string,
  sizeBytes: number,
): DiscoveredFile {
  const base: DiscoveredFile = {
    path: path.resolve(filePath),
    relativePath: toPosixPath(relativePath),
    kind,
    scope,
    loadMode,
    sizeBytes,
    content,
  };

  if (kind === 'cursor-mdc' || kind === 'claude-skill') {
    const parsed = parseFrontmatter(content);
    if (parsed.frontmatter) {
      base.frontmatter = parsed.frontmatter;
    }
    if (parsed.rawFrontmatter !== undefined) {
      base.rawFrontmatter = parsed.rawFrontmatter;
    }
    if (kind === 'cursor-mdc') {
      base.loadMode = classifyMdcLoadMode(parsed.frontmatter);
    }
  }

  return base;
}

function hasNonEmptyRecord(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0);
}

export async function discoverConfigs(options: DiscoverOptions): Promise<DiscoveryResult> {
  const rootDir = path.resolve(options.rootDir);
  const includeUserConfig = options.includeUserConfig ?? true;
  const homeDir = path.resolve(options.homeDir ?? os.homedir());
  const maxDepth = options.maxDepth ?? 8;

  const byNormalizedPath = new Map<string, DiscoveredFile>();
  const mcpConfigParseErrors: McpParseError[] = [];

  const addFileIfPresent = async (
    absPath: string,
    relativePath: string,
    kind: ConfigKind,
    scope: ConfigScope,
    loadMode: LoadMode,
  ): Promise<void> => {
    const norm = normalizeComparablePath(absPath);
    if (byNormalizedPath.has(norm)) {
      return;
    }
    const data = await readTextIfFile(absPath);
    if (!data) {
      return;
    }
    byNormalizedPath.set(
      norm,
      buildDiscoveredFile(absPath, relativePath, kind, scope, loadMode, data.content, data.sizeBytes),
    );
  };

  // 1. Direct project-level files
  await Promise.all([
    addFileIfPresent(path.join(rootDir, '.cursorrules'), '.cursorrules', 'cursorrules', 'project', 'always-on'),
    addFileIfPresent(path.join(rootDir, 'CLAUDE.md'), 'CLAUDE.md', 'claude-md', 'project', 'always-on'),
    addFileIfPresent(
      path.join(rootDir, '.claude', 'CLAUDE.md'),
      '.claude/CLAUDE.md',
      'claude-md',
      'project',
      'always-on',
    ),
    addFileIfPresent(path.join(rootDir, 'AGENTS.md'), 'AGENTS.md', 'agents-md', 'project', 'always-on'),
    addFileIfPresent(
      path.join(rootDir, '.cursor', 'mcp.json'),
      '.cursor/mcp.json',
      'mcp-config',
      'project',
      'config',
    ),
    addFileIfPresent(path.join(rootDir, '.mcp.json'), '.mcp.json', 'mcp-config', 'project', 'config'),
    addFileIfPresent(
      path.join(rootDir, '.claude', 'settings.json'),
      '.claude/settings.json',
      'claude-settings',
      'project',
      'config',
    ),
    addFileIfPresent(
      path.join(rootDir, '.claude', 'settings.local.json'),
      '.claude/settings.local.json',
      'claude-settings',
      'project',
      'config',
    ),
  ]);

  // 2. Project .cursor/rules/**/*.mdc
  const cursorRulesDir = path.join(rootDir, '.cursor', 'rules');
  await walkDirectory(cursorRulesDir, maxDepth, async (fullPath, entryName) => {
    if (entryName.toLowerCase().endsWith('.mdc')) {
      const rel = path.relative(rootDir, fullPath);
      await addFileIfPresent(fullPath, rel, 'cursor-mdc', 'project', 'always-on');
    }
  });

  // 3. Project .claude/skills/**/SKILL.md
  const projectSkillsDir = path.join(rootDir, '.claude', 'skills');
  await walkDirectory(projectSkillsDir, maxDepth, async (fullPath, entryName) => {
    if (entryName === 'SKILL.md') {
      const rel = path.relative(rootDir, fullPath);
      await addFileIfPresent(fullPath, rel, 'claude-skill', 'project', 'on-demand');
    }
  });

  // 4. Nested CLAUDE.md and AGENTS.md inside project subdirectories
  await walkDirectory(rootDir, maxDepth, async (fullPath, entryName, depth) => {
    if (depth === 0) {
      return;
    }
    if (entryName === 'CLAUDE.md') {
      const rel = toPosixPath(path.relative(rootDir, fullPath));
      if (rel === '.claude/CLAUDE.md') {
        return;
      }
      await addFileIfPresent(fullPath, rel, 'claude-md', 'project', 'conditional');
    } else if (entryName === 'AGENTS.md') {
      const rel = toPosixPath(path.relative(rootDir, fullPath));
      await addFileIfPresent(fullPath, rel, 'agents-md', 'project', 'conditional');
    }
  });

  // 5. User-scope configs
  if (includeUserConfig) {
    await Promise.all([
      addFileIfPresent(
        path.join(homeDir, '.claude', 'CLAUDE.md'),
        '~/.claude/CLAUDE.md',
        'claude-md',
        'user',
        'always-on',
      ),
      addFileIfPresent(
        path.join(homeDir, '.claude', 'settings.json'),
        '~/.claude/settings.json',
        'claude-settings',
        'user',
        'config',
      ),
      addFileIfPresent(
        path.join(homeDir, '.cursor', 'mcp.json'),
        '~/.cursor/mcp.json',
        'mcp-config',
        'user',
        'config',
      ),
    ]);

    const userSkillsDir = path.join(homeDir, '.claude', 'skills');
    await walkDirectory(userSkillsDir, maxDepth, async (fullPath, entryName) => {
      if (entryName === 'SKILL.md') {
        const rel = `~/.claude/skills/${toPosixPath(path.relative(userSkillsDir, fullPath))}`;
        await addFileIfPresent(fullPath, rel, 'claude-skill', 'user', 'on-demand');
      }
    });

    const claudeJsonPath = path.join(homeDir, '.claude.json');
    const claudeJsonData = await readTextIfFile(claudeJsonPath);
    if (claudeJsonData) {
      try {
        const parsed = JSON.parse(claudeJsonData.content) as Record<string, unknown>;
        const hasTopLevelMcp = hasNonEmptyRecord(parsed.mcpServers);
        const normalizedRoot = normalizeComparablePath(rootDir);
        let hasMatchingProjectMcp = false;

        if (parsed.projects && typeof parsed.projects === 'object' && !Array.isArray(parsed.projects)) {
          for (const [projPath, projConfig] of Object.entries(parsed.projects as Record<string, unknown>)) {
            if (normalizeComparablePath(projPath) === normalizedRoot) {
              if (
                projConfig &&
                typeof projConfig === 'object' &&
                hasNonEmptyRecord((projConfig as Record<string, unknown>).mcpServers)
              ) {
                hasMatchingProjectMcp = true;
                break;
              }
            }
          }
        }

        if (hasTopLevelMcp || hasMatchingProjectMcp) {
          const norm = normalizeComparablePath(claudeJsonPath);
          if (!byNormalizedPath.has(norm)) {
            byNormalizedPath.set(
              norm,
              buildDiscoveredFile(
                claudeJsonPath,
                '~/.claude.json',
                'mcp-config',
                'user',
                'config',
                claudeJsonData.content,
                claudeJsonData.sizeBytes,
              ),
            );
          }
        }
      } catch (err) {
        mcpConfigParseErrors.push({
          file: '~/.claude.json',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const files = Array.from(byNormalizedPath.values()).sort((a, b) => {
    if (a.scope !== b.scope) {
      return a.scope === 'project' ? -1 : 1;
    }
    return a.relativePath.localeCompare(b.relativePath);
  });

  return {
    rootDir,
    includeUserConfig,
    files,
    mcpConfigParseErrors,
  };
}

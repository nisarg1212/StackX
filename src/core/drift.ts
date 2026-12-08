import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { DiscoveredFile, DiscoveryResult, DriftIssue } from '../types.js';

const RULE_KINDS = new Set(['cursorrules', 'cursor-mdc', 'claude-md', 'agents-md']);

const KNOWN_PATH_PREFIXES = [
  'src/',
  'app/',
  'lib/',
  'pages/',
  'components/',
  'packages/',
  'apps/',
  'scripts/',
  'test/',
  'tests/',
  'docs/',
  'config/',
  'public/',
  'prisma/',
  'supabase/',
  'server/',
  'client/',
  'api/',
  'cmd/',
  'internal/',
  'pkg/',
  './',
  '.github/',
  '.cursor/',
  '.claude/',
];

const KNOWN_FILE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.mdx',
  '.yml',
  '.yaml',
  '.toml',
  '.sql',
  '.prisma',
  '.py',
  '.go',
  '.rs',
  '.css',
  '.scss',
  '.html',
  '.sh',
]);

const NON_PATH_PAIRS = new Set([
  'ci/cd',
  'i/o',
  'n/a',
  'utf-8',
  'http/2',
  'tcp/ip',
  'read/write',
  'true/false',
  'yes/no',
  'a/b',
]);

const MIME_PREFIXES = ['application/', 'text/', 'image/', 'audio/', 'video/', 'multipart/'];

const PM_BUILTINS = new Set([
  'install',
  'i',
  'add',
  'remove',
  'rm',
  'uninstall',
  'update',
  'up',
  'upgrade',
  'exec',
  'dlx',
  'init',
  'publish',
  'pack',
  'login',
  'logout',
  'config',
  'store',
  'cache',
  'env',
  'audit',
  'outdated',
  'list',
  'ls',
  'info',
  'why',
  'link',
  'unlink',
  'create',
  'patch',
  'workspaces',
  'workspace',
  'set',
  'version',
  'help',
  'run',
  'setup',
  'approve-builds',
]);

const NODE_BUILTINS = new Set([
  'fs',
  'path',
  'os',
  'http',
  'https',
  'crypto',
  'util',
  'url',
  'stream',
  'events',
  'buffer',
  'child_process',
  'process',
  'assert',
  'timers',
  'net',
  'tls',
  'dns',
  'zlib',
  'readline',
  'worker_threads',
  'perf_hooks',
]);

const KNOWN_NPM_PACKAGES = new Set([
  'moment',
  'lodash',
  'axios',
  'express',
  'fastify',
  'react',
  'vue',
  'svelte',
  'next',
  'vite',
  'webpack',
  'esbuild',
  'tsup',
  'zod',
  'yup',
  'joi',
  'valibot',
  'prisma',
  'drizzle-orm',
  'typeorm',
  'sequelize',
  'mongoose',
  'knex',
  'kysely',
  'redux',
  'zustand',
  'jotai',
  'tailwindcss',
  'styled-components',
  'dayjs',
  'date-fns',
  'luxon',
  'jest',
  'vitest',
  'mocha',
  'cypress',
  'playwright',
  'puppeteer',
  'eslint',
  'prettier',
  'biome',
  'winston',
  'pino',
  'helmet',
  'cors',
  'dotenv',
  'chalk',
  'commander',
  'yargs',
  'execa',
  'glob',
  'fast-glob',
  'uuid',
  'nanoid',
  'bcrypt',
  'jsonwebtoken',
  'stripe',
  'openai',
  'ioredis',
  'redis',
  'pg',
  'mysql2',
  'better-sqlite3',
  'ramda',
  'immer',
  'rxjs',
  'clsx',
  'tailwind-merge',
  'lucide-react',
  'recharts',
  'd3',
  'sharp',
  'bullmq',
]);

function getBodyStartLineIndex(file: DiscoveredFile, lines: string[]): number {
  if (file.kind !== 'cursor-mdc' && file.kind !== 'claude-skill') {
    return 0;
  }
  const firstLine = (lines[0] ?? '').replace(/^\uFEFF/, '').trim();
  if (firstLine !== '---') {
    return 0;
  }
  for (let i = 1; i < lines.length; i += 1) {
    if ((lines[i] ?? '').trim() === '---') {
      return i + 1;
    }
  }
  return 0;
}

function cleanCandidatePath(raw: string): string {
  return raw.trim().replace(/[.,;:)\]]+$/, '');
}

function isLikelyProjectPath(candidate: string): boolean {
  if (!candidate || !candidate.includes('/')) {
    return false;
  }
  if (
    candidate.startsWith('/') ||
    candidate.startsWith('@') ||
    candidate.startsWith('~/') ||
    candidate.includes('://')
  ) {
    return false;
  }
  if (/[*?{}[\]<>$]/.test(candidate)) {
    return false;
  }
  const lower = candidate.toLowerCase();
  if (NON_PATH_PAIRS.has(lower)) {
    return false;
  }
  if (MIME_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return false;
  }

  if (KNOWN_PATH_PREFIXES.some((prefix) => candidate.startsWith(prefix))) {
    return true;
  }

  const ext = path.posix.extname(lower);
  if (ext && KNOWN_FILE_EXTENSIONS.has(ext)) {
    return true;
  }

  return false;
}

function extractPathCandidates(line: string): string[] {
  const results: string[] = [];
  const seen = new Set<string>();

  const backtickRe = /`([^`\r\n]+)`/g;
  for (const match of line.matchAll(backtickRe)) {
    const raw = (match[1] ?? '').trim();
    if (!raw || raw.includes(' ')) {
      continue;
    }
    const cleaned = cleanCandidatePath(raw);
    if (isLikelyProjectPath(cleaned) && !seen.has(cleaned)) {
      seen.add(cleaned);
      results.push(cleaned);
    }
  }

  const plainRe = /(?:^|[\s(])((?:\.\/|\.[a-z]+\/|[A-Za-z0-9_-]+\/)[A-Za-z0-9._/-]+)/g;
  for (const match of line.matchAll(plainRe)) {
    const cleaned = cleanCandidatePath(match[1] ?? '');
    if (isLikelyProjectPath(cleaned) && !seen.has(cleaned)) {
      seen.add(cleaned);
      results.push(cleaned);
    }
  }

  return results;
}

function normalizePackageName(specifier: string): string | null {
  const trimmed = specifier.trim();
  if (!trimmed || trimmed.startsWith('.') || trimmed.startsWith('/') || trimmed.startsWith('node:')) {
    return null;
  }
  if (trimmed.startsWith('@')) {
    const parts = trimmed.split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      return null;
    }
    return `${parts[0]}/${parts[1]}`;
  }
  const base = trimmed.split('/')[0] ?? '';
  if (!base || NODE_BUILTINS.has(base)) {
    return null;
  }
  return base;
}

async function loadPackageJsonInfo(rootDir: string): Promise<{
  hasPackageJson: boolean;
  scripts: Set<string>;
  packages: Set<string>;
}> {
  const pkgPath = path.join(rootDir, 'package.json');
  try {
    const raw = await fs.readFile(pkgPath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const scripts = new Set<string>();
    if (parsed.scripts && typeof parsed.scripts === 'object' && !Array.isArray(parsed.scripts)) {
      for (const name of Object.keys(parsed.scripts as Record<string, unknown>)) {
        scripts.add(name);
      }
    }

    const packages = new Set<string>();
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      const obj = parsed[field];
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const dep of Object.keys(obj as Record<string, unknown>)) {
          packages.add(dep);
        }
      }
    }

    return { hasPackageJson: true, scripts, packages };
  } catch {
    return {
      hasPackageJson: false,
      scripts: new Set<string>(),
      packages: new Set<string>(),
    };
  }
}

async function pathExists(absPath: string): Promise<boolean> {
  try {
    await fs.access(absPath);
    return true;
  } catch {
    return false;
  }
}

export async function detectDrift(discovery: DiscoveryResult): Promise<DriftIssue[]> {
  const issues: DriftIssue[] = [];
  const seen = new Set<string>();
  const existenceCache = new Map<string, boolean>();

  const { hasPackageJson, scripts, packages } = await loadPackageJsonInfo(discovery.rootDir);

  const pushIssue = (issue: DriftIssue): void => {
    const key = `${issue.code}|${issue.file}|${issue.line}|${issue.reference}`;
    if (!seen.has(key)) {
      seen.add(key);
      issues.push(issue);
    }
  };

  for (const file of discovery.files) {
    if (file.scope !== 'project' || !RULE_KINDS.has(file.kind)) {
      continue;
    }

    const lines = file.content.split(/\r?\n/);
    const startIndex = getBodyStartLineIndex(file, lines);

    for (let idx = startIndex; idx < lines.length; idx += 1) {
      const lineText = lines[idx] ?? '';
      const lineNum = idx + 1;

      // 1. File Path Drift
      const pathCandidates = extractPathCandidates(lineText);
      for (const candidate of pathCandidates) {
        const resolved = path.resolve(discovery.rootDir, candidate);
        let exists = existenceCache.get(resolved);
        if (exists === undefined) {
          exists = await pathExists(resolved);
          existenceCache.set(resolved, exists);
        }
        if (!exists) {
          pushIssue({
            code: 'DRIFT_MISSING_FILE',
            severity: 'warn',
            file: file.relativePath,
            line: lineNum,
            reference: candidate,
            message: `Referenced path '${candidate}' does not exist on disk.`,
          });
        }
      }

      // 2. Script Drift
      if (hasPackageJson) {
        const npmRunRe = /\b(npm)\s+run\s+([A-Za-z0-9:._-]+)/g;
        for (const match of lineText.matchAll(npmRunRe)) {
          const scriptName = match[2] ?? '';
          if (scriptName && !scripts.has(scriptName)) {
            pushIssue({
              code: 'DRIFT_MISSING_SCRIPT',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: `npm run ${scriptName}`,
              message: `Script '${scriptName}' (from 'npm run ${scriptName}') is missing in package.json.`,
            });
          }
        }

        const otherRunRe = /\b(pnpm|yarn|bun)\s+run\s+([A-Za-z0-9:._-]+)/g;
        for (const match of lineText.matchAll(otherRunRe)) {
          const pm = match[1] ?? '';
          const scriptName = match[2] ?? '';
          if (scriptName && !scripts.has(scriptName)) {
            pushIssue({
              code: 'DRIFT_MISSING_SCRIPT',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: `${pm} run ${scriptName}`,
              message: `Script '${scriptName}' (from '${pm} run ${scriptName}') is missing in package.json.`,
            });
          }
        }

        const shorthandRe = /\b(pnpm|yarn)\s+([A-Za-z0-9:._-]+)/g;
        for (const match of lineText.matchAll(shorthandRe)) {
          const pm = match[1] ?? '';
          const token = match[2] ?? '';
          if (token && !PM_BUILTINS.has(token) && !token.startsWith('-') && !scripts.has(token)) {
            pushIssue({
              code: 'DRIFT_MISSING_SCRIPT',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: `${pm} ${token}`,
              message: `Script '${token}' (from '${pm} ${token}') is missing in package.json.`,
            });
          }
        }

        const npmDirectRe = /\bnpm\s+(test|start)\b/g;
        for (const match of lineText.matchAll(npmDirectRe)) {
          const scriptName = match[1] ?? '';
          if (scriptName && !scripts.has(scriptName)) {
            pushIssue({
              code: 'DRIFT_MISSING_SCRIPT',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: `npm ${scriptName}`,
              message: `Script '${scriptName}' (from 'npm ${scriptName}') is missing in package.json.`,
            });
          }
        }
      }

      // 3. Package Drift
      if (hasPackageJson && packages.size > 0) {
        const importRe = /\bfrom\s+['"](@?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)?)['"]/g;
        for (const match of lineText.matchAll(importRe)) {
          const pkgName = normalizePackageName(match[1] ?? '');
          if (pkgName && !packages.has(pkgName)) {
            pushIssue({
              code: 'DRIFT_MISSING_PACKAGE',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: pkgName,
              message: `Referenced package '${pkgName}' is not listed in package.json.`,
            });
          }
        }

        const requireRe = /\brequire\(\s*['"](@?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)?)['"]\s*\)/g;
        for (const match of lineText.matchAll(requireRe)) {
          const pkgName = normalizePackageName(match[1] ?? '');
          if (pkgName && !packages.has(pkgName)) {
            pushIssue({
              code: 'DRIFT_MISSING_PACKAGE',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: pkgName,
              message: `Referenced package '${pkgName}' is not listed in package.json.`,
            });
          }
        }

        const installRe =
          /\b(?:npm\s+(?:i|install)|pnpm\s+add|yarn\s+add|bun\s+add)\s+(?:-[A-Za-z-]+\s+)*(@?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)?)/g;
        for (const match of lineText.matchAll(installRe)) {
          const pkgName = normalizePackageName(match[1] ?? '');
          if (pkgName && !packages.has(pkgName)) {
            pushIssue({
              code: 'DRIFT_MISSING_PACKAGE',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: pkgName,
              message: `Referenced package '${pkgName}' is not listed in package.json.`,
            });
          }
        }

        const proseCueRe =
          /\b(?:use|using|prefer|with|via)\s+`(@?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)?)`/gi;
        for (const match of lineText.matchAll(proseCueRe)) {
          const raw = match[1] ?? '';
          const pkgName = normalizePackageName(raw);
          if (!pkgName) {
            continue;
          }
          const isScopedOrKnown = pkgName.startsWith('@') || KNOWN_NPM_PACKAGES.has(pkgName);
          if (isScopedOrKnown && !packages.has(pkgName)) {
            pushIssue({
              code: 'DRIFT_MISSING_PACKAGE',
              severity: 'warn',
              file: file.relativePath,
              line: lineNum,
              reference: pkgName,
              message: `Referenced package '${pkgName}' is not listed in package.json.`,
            });
          }
        }
      }
    }
  }

  return issues.sort((a, b) => {
    const fileCmp = a.file.localeCompare(b.file);
    if (fileCmp !== 0) {
      return fileCmp;
    }
    return a.line - b.line;
  });
}

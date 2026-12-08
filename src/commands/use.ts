import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { parseMcpConfigs } from '../core/mcp.js';
import type {
  DiscoveredFile,
  McpProfilesStore,
  ProfileSummary,
  UseResult,
} from '../types.js';
import { createStyler, formatTokens } from '../utils/ansi.js';

const PROJECT_MCP_CANDIDATES = ['.cursor/mcp.json', '.mcp.json'] as const;

function getStorePath(targetDir: string): string {
  return path.join(targetDir, '.stackx', 'profiles.json');
}

function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
    '-',
    pad(date.getMilliseconds(), 3),
  ].join('');
}

async function readJsonObject(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function filterServersForProfile(
  snapshotServers: Record<string, unknown>,
  profileServers: string[] | '*',
): Record<string, unknown> {
  if (profileServers === '*') {
    return { ...snapshotServers };
  }
  const allow = new Set(profileServers);
  const filtered: Record<string, unknown> = {};
  for (const [name, cfg] of Object.entries(snapshotServers)) {
    if (allow.has(name)) {
      filtered[name] = cfg;
    }
  }
  return filtered;
}

function estimateProfileOverhead(
  targetDir: string,
  store: McpProfilesStore,
  serversSpec: string[] | '*',
): { serverCount: number; serverNames: string[]; estimatedTokens: number } {
  const virtualFiles: DiscoveredFile[] = [];
  const serverNames: string[] = [];

  for (const relPath of store.discoveredConfigFiles) {
    const snapServers = store.snapshot[relPath] ?? {};
    const filtered = filterServersForProfile(snapServers, serversSpec);
    for (const name of Object.keys(filtered)) {
      if (!serverNames.includes(name)) {
        serverNames.push(name);
      }
    }
    const content = JSON.stringify({ mcpServers: filtered });
    virtualFiles.push({
      path: path.join(targetDir, relPath),
      relativePath: relPath,
      kind: 'mcp-config',
      scope: 'project',
      loadMode: 'config',
      sizeBytes: content.length,
      content,
    });
  }

  const { servers } = parseMcpConfigs(virtualFiles, targetDir);
  const activeServers = servers.filter((s) => !s.disabled);
  const estimatedTokens = activeServers.reduce((sum, s) => sum + s.estimatedTokens, 0);

  return {
    serverCount: serverNames.length,
    serverNames,
    estimatedTokens,
  };
}

async function measureOnDiskMcpTokens(
  targetDir: string,
  configFiles: string[],
): Promise<{ activeCount: number; totalTokens: number }> {
  const files: DiscoveredFile[] = [];
  for (const relPath of configFiles) {
    const absPath = path.join(targetDir, relPath);
    try {
      const content = await fs.readFile(absPath, 'utf8');
      files.push({
        path: absPath,
        relativePath: relPath,
        kind: 'mcp-config',
        scope: 'project',
        loadMode: 'config',
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        content,
      });
    } catch {
      // ignore missing file
    }
  }

  const { servers } = parseMcpConfigs(files, targetDir);
  const active = servers.filter((s) => !s.disabled);
  return {
    activeCount: active.length,
    totalTokens: active.reduce((sum, s) => sum + s.estimatedTokens, 0),
  };
}

export async function initOrLoadProfiles(targetDirInput: string): Promise<{
  store: McpProfilesStore;
  initialized: boolean;
  storePath: string;
}> {
  const targetDir = path.resolve(targetDirInput);
  const storePath = getStorePath(targetDir);

  const existing = await readJsonObject(storePath);
  if (existing && existing.version === 1 && existing.snapshot && existing.profiles) {
    return {
      store: existing as unknown as McpProfilesStore,
      initialized: false,
      storePath,
    };
  }

  const discoveredConfigFiles: string[] = [];
  const snapshot: Record<string, Record<string, unknown>> = {};

  for (const relPath of PROJECT_MCP_CANDIDATES) {
    const absPath = path.join(targetDir, relPath);
    const parsed = await readJsonObject(absPath);
    if (!parsed) {
      continue;
    }
    const mcpServers = parsed.mcpServers;
    if (mcpServers && typeof mcpServers === 'object' && !Array.isArray(mcpServers)) {
      discoveredConfigFiles.push(relPath);
      snapshot[relPath] = { ...(mcpServers as Record<string, unknown>) };
    }
  }

  if (discoveredConfigFiles.length === 0) {
    throw new Error(
      'No project MCP config found (.cursor/mcp.json or .mcp.json). Nothing to snapshot.',
    );
  }

  const store: McpProfilesStore = {
    version: 1,
    activeProfile: 'full',
    discoveredConfigFiles,
    snapshot,
    profiles: {
      full: {
        description: 'All snapshotted MCP servers enabled',
        servers: '*',
      },
      minimal: {
        description: '0 MCP servers enabled (maximum context window)',
        servers: [],
      },
    },
  };

  await fs.mkdir(path.dirname(storePath), { recursive: true });
  await fs.writeFile(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');

  return { store, initialized: true, storePath };
}

export async function listProfiles(options?: { targetDir?: string }): Promise<{
  targetDir: string;
  activeProfile: string;
  profiles: ProfileSummary[];
  initialized: boolean;
}> {
  const targetDir = path.resolve(options?.targetDir ?? process.cwd());
  const { store, initialized } = await initOrLoadProfiles(targetDir);

  const profiles: ProfileSummary[] = Object.entries(store.profiles).map(([name, def]) => {
    const est = estimateProfileOverhead(targetDir, store, def.servers);
    return {
      name,
      description: def.description,
      active: name === store.activeProfile,
      serverCount: est.serverCount,
      servers: est.serverNames,
      estimatedTokens: est.estimatedTokens,
    };
  });

  return {
    targetDir,
    activeProfile: store.activeProfile,
    profiles,
    initialized,
  };
}

export async function saveProfile(options: {
  targetDir?: string;
  name: string;
  servers: string[];
  description?: string;
}): Promise<{ targetDir: string; profile: ProfileSummary }> {
  const targetDir = path.resolve(options.targetDir ?? process.cwd());
  const name = options.name.trim();

  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    throw new Error(`Invalid profile name '${name}'. Use only letters, numbers, '-' or '_'.`);
  }
  if (name === 'full' || name === 'minimal') {
    throw new Error(`Cannot overwrite built-in profile '${name}'. Choose a custom name.`);
  }

  const { store, storePath } = await initOrLoadProfiles(targetDir);
  const cleanedServers = Array.from(new Set(options.servers.map((s) => s.trim()).filter(Boolean)));
  const description =
    options.description?.trim() ||
    `Custom profile (${cleanedServers.length > 0 ? cleanedServers.join(', ') : 'empty'})`;

  store.profiles[name] = {
    description,
    servers: cleanedServers,
  };

  await fs.writeFile(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');

  const est = estimateProfileOverhead(targetDir, store, cleanedServers);
  return {
    targetDir,
    profile: {
      name,
      description,
      active: store.activeProfile === name,
      serverCount: est.serverCount,
      servers: est.serverNames,
      estimatedTokens: est.estimatedTokens,
    },
  };
}

export async function runUse(options: {
  targetDir?: string;
  profile: string;
}): Promise<UseResult> {
  const targetDir = path.resolve(options.targetDir ?? process.cwd());
  const { store, storePath } = await initOrLoadProfiles(targetDir);

  const profileDef = store.profiles[options.profile];
  if (!profileDef) {
    const available = Object.keys(store.profiles).join(', ');
    throw new Error(`Unknown MCP profile '${options.profile}'. Available profiles: ${available}`);
  }

  const previousProfile = store.activeProfile;
  const before = await measureOnDiskMcpTokens(targetDir, store.discoveredConfigFiles);

  const backupDir = path.join(
    targetDir,
    '.stackx',
    'backups',
    `${formatBackupTimestamp()}-${options.profile}`,
  );
  await fs.mkdir(backupDir, { recursive: true });

  const updatedFiles: string[] = [];

  for (const relPath of store.discoveredConfigFiles) {
    const absPath = path.join(targetDir, relPath);
    const existingObj = (await readJsonObject(absPath)) ?? {};

    try {
      const rawExisting = await fs.readFile(absPath, 'utf8');
      const backupFile = path.join(backupDir, relPath);
      await fs.mkdir(path.dirname(backupFile), { recursive: true });
      await fs.writeFile(backupFile, rawExisting, 'utf8');
    } catch {
      // ignore if file didn't exist on disk
    }

    const snapServers = store.snapshot[relPath] ?? {};
    const nextServers = filterServersForProfile(snapServers, profileDef.servers);
    const nextObj = {
      ...existingObj,
      mcpServers: nextServers,
    };

    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, `${JSON.stringify(nextObj, null, 2)}\n`, 'utf8');
    updatedFiles.push(relPath);
  }

  const after = await measureOnDiskMcpTokens(targetDir, store.discoveredConfigFiles);
  store.activeProfile = options.profile;
  await fs.writeFile(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');

  return {
    targetDir,
    previousProfile,
    activeProfile: options.profile,
    backupDir,
    updatedFiles,
    activeServerCount: after.activeCount,
    beforeTokens: before.totalTokens,
    afterTokens: after.totalTokens,
    savedTokens: before.totalTokens - after.totalTokens,
  };
}

export function formatProfileList(
  data: { targetDir: string; activeProfile: string; profiles: ProfileSummary[] },
  options?: { useColor?: boolean },
): string {
  const c = createStyler(options?.useColor ?? false);
  const lines: string[] = [];

  lines.push(c.bold(c.cyan('stackx use --list')));
  lines.push(`${c.dim('Target:')} ${data.targetDir}`);
  lines.push('');

  for (const p of data.profiles) {
    const marker = p.active ? c.green('*') : ' ';
    const activeTag = p.active ? ` ${c.green('[active]')}` : '';
    lines.push(
      `  ${marker} ${c.bold(p.name)}${activeTag} — ${p.serverCount} server${p.serverCount === 1 ? '' : 's'}, ~${formatTokens(p.estimatedTokens)} tokens`,
    );
    lines.push(`    ${c.dim(p.description)}`);
  }

  return lines.join('\n');
}

export function formatUseResult(result: UseResult, options?: { useColor?: boolean }): string {
  const c = createStyler(options?.useColor ?? false);
  const lines: string[] = [];

  lines.push(
    `${c.bold(c.cyan('stackx use'))} ${c.bold(result.activeProfile)} ${c.dim(`(was ${result.previousProfile})`)}`,
  );
  lines.push(`${c.dim('Target:')} ${result.targetDir}`);
  lines.push(
    `${c.dim('Active MCPs:')} ${result.activeServerCount}  ` +
      `${c.dim('Estimated overhead:')} ~${formatTokens(result.afterTokens)} tokens` +
      (result.savedTokens > 0
        ? ` ${c.green(`(saved ~${formatTokens(result.savedTokens)} tokens)`)}`
        : ''),
  );
  lines.push(`${c.dim('Updated:')} ${result.updatedFiles.join(', ')}`);
  lines.push(`${c.dim('Backup:')} ${result.backupDir}`);

  return lines.join('\n');
}

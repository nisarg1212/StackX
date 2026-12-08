import type { DiscoveredFile, McpParseError, McpServerEntry } from '../types.js';
import { normalizeComparablePath } from './discovery.js';

interface KnownMcpEstimate {
  keywords: string[];
  tools: number;
  tokens: number;
}

const KNOWN_MCP_ESTIMATES: KnownMcpEstimate[] = [
  { keywords: ['github'], tools: 26, tokens: 9100 },
  { keywords: ['playwright'], tools: 22, tokens: 7700 },
  { keywords: ['puppeteer'], tools: 7, tokens: 2450 },
  { keywords: ['supabase'], tools: 20, tokens: 7000 },
  { keywords: ['postgres', 'postgresql'], tools: 6, tokens: 2100 },
  { keywords: ['sqlite'], tools: 6, tokens: 2100 },
  { keywords: ['filesystem'], tools: 11, tokens: 3850 },
  { keywords: ['notion'], tools: 19, tokens: 6650 },
  { keywords: ['linear'], tools: 16, tokens: 5600 },
  { keywords: ['slack'], tools: 8, tokens: 2800 },
  { keywords: ['figma'], tools: 14, tokens: 4900 },
  { keywords: ['firecrawl'], tools: 10, tokens: 3500 },
  { keywords: ['stripe'], tools: 18, tokens: 6300 },
  { keywords: ['sentry'], tools: 12, tokens: 4200 },
  { keywords: ['memory', 'knowledge-graph'], tools: 9, tokens: 3150 },
  { keywords: ['sequential-thinking', 'sequentialthinking'], tools: 1, tokens: 950 },
  { keywords: ['context7'], tools: 2, tokens: 750 },
  { keywords: ['fetch'], tools: 1, tokens: 450 },
  { keywords: ['brave-search', 'perplexity'], tools: 2, tokens: 800 },
  { keywords: ['docker'], tools: 12, tokens: 4200 },
  { keywords: ['jira', 'atlassian'], tools: 20, tokens: 7000 },
  { keywords: ['gdrive', 'google-drive'], tools: 8, tokens: 2800 },
  { keywords: ['chrome-devtools'], tools: 18, tokens: 6300 },
  { keywords: ['stitch'], tools: 12, tokens: 4200 },
];

const DEFAULT_MCP_TOOLS = 8;
const DEFAULT_MCP_TOKENS = 2800;

function estimateMcpOverhead(
  name: string,
  command?: string,
  args?: string[],
  url?: string,
): { tools: number; tokens: number; source: 'known-catalog' | 'default-heuristic' } {
  const haystack = [name, command ?? '', ...(args ?? []), url ?? ''].join(' ').toLowerCase();

  for (const entry of KNOWN_MCP_ESTIMATES) {
    if (entry.keywords.some((kw) => haystack.includes(kw))) {
      return {
        tools: entry.tools,
        tokens: entry.tokens,
        source: 'known-catalog',
      };
    }
  }

  return {
    tools: DEFAULT_MCP_TOOLS,
    tokens: DEFAULT_MCP_TOKENS,
    source: 'default-heuristic',
  };
}

function detectTransport(cfg: Record<string, unknown>): McpServerEntry['transport'] {
  if (typeof cfg.command === 'string' && cfg.command.trim().length > 0) {
    return 'stdio';
  }
  const typeVal = typeof cfg.type === 'string' ? cfg.type.toLowerCase() : '';
  const urlVal = typeof cfg.url === 'string' ? cfg.url.toLowerCase() : '';
  if (typeVal === 'sse' || urlVal.endsWith('/sse')) {
    return 'sse';
  }
  if (typeof cfg.url === 'string' && cfg.url.trim().length > 0) {
    return 'http';
  }
  return 'unknown';
}

function extractServerEntries(
  mcpServersObj: unknown,
  file: DiscoveredFile,
  out: McpServerEntry[],
): void {
  if (!mcpServersObj || typeof mcpServersObj !== 'object' || Array.isArray(mcpServersObj)) {
    return;
  }

  for (const [name, rawCfg] of Object.entries(mcpServersObj as Record<string, unknown>)) {
    if (!rawCfg || typeof rawCfg !== 'object' || Array.isArray(rawCfg)) {
      continue;
    }

    const cfg = rawCfg as Record<string, unknown>;
    const command = typeof cfg.command === 'string' ? cfg.command : undefined;
    const args = Array.isArray(cfg.args)
      ? cfg.args.filter((item): item is string => typeof item === 'string')
      : undefined;
    const url = typeof cfg.url === 'string' ? cfg.url : undefined;
    const envKeys =
      cfg.env && typeof cfg.env === 'object' && !Array.isArray(cfg.env)
        ? Object.keys(cfg.env as Record<string, unknown>)
        : [];
    const disabled = Boolean(cfg.disabled);

    const estimate = estimateMcpOverhead(name, command, args, url);

    out.push({
      name,
      sourceFile: file.relativePath,
      scope: file.scope,
      transport: detectTransport(cfg),
      command,
      args,
      url,
      envKeys,
      disabled,
      estimatedTools: estimate.tools,
      estimatedTokens: disabled ? 0 : estimate.tokens,
      estimationSource: estimate.source,
    });
  }
}

export function parseMcpConfigs(
  files: DiscoveredFile[],
  targetRootDir: string,
): { servers: McpServerEntry[]; errors: McpParseError[] } {
  const servers: McpServerEntry[] = [];
  const errors: McpParseError[] = [];
  const normalizedTargetRoot = normalizeComparablePath(targetRootDir);

  for (const file of files) {
    if (file.kind !== 'mcp-config') {
      continue;
    }

    let parsed: Record<string, unknown>;
    try {
      const raw = JSON.parse(file.content);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        errors.push({
          file: file.relativePath,
          error: 'Expected top-level JSON object',
        });
        continue;
      }
      parsed = raw as Record<string, unknown>;
    } catch (err) {
      errors.push({
        file: file.relativePath,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    extractServerEntries(parsed.mcpServers, file, servers);

    if (
      file.relativePath === '~/.claude.json' &&
      parsed.projects &&
      typeof parsed.projects === 'object' &&
      !Array.isArray(parsed.projects)
    ) {
      for (const [projPath, projCfg] of Object.entries(parsed.projects as Record<string, unknown>)) {
        if (normalizeComparablePath(projPath) === normalizedTargetRoot) {
          if (projCfg && typeof projCfg === 'object' && !Array.isArray(projCfg)) {
            extractServerEntries((projCfg as Record<string, unknown>).mcpServers, file, servers);
          }
        }
      }
    }
  }

  return { servers, errors };
}

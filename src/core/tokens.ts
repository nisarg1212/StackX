import { countTokens } from 'gpt-tokenizer/encoding/cl100k_base';
import type {
  DiscoveryResult,
  McpParseError,
  TokenAuditFile,
  TokenAuditSummary,
} from '../types.js';
import { parseMcpConfigs } from './mcp.js';

export const DEFAULT_CONTEXT_WINDOW = 200_000;
export const OVERSIZED_RULE_THRESHOLD = 1_500;
export const DEFAULT_SKILL_METADATA_TOKENS = 80;

export function countExactTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return countTokens(text);
}

export function auditTokens(
  discovery: DiscoveryResult,
  options?: { contextWindow?: number },
): { summary: TokenAuditSummary; mcpErrors: McpParseError[] } {
  const contextWindow = options?.contextWindow ?? DEFAULT_CONTEXT_WINDOW;

  let alwaysOnRuleTokens = 0;
  let skillMetadataTokens = 0;
  let onDemandTokens = 0;

  const files: TokenAuditFile[] = [];

  for (const file of discovery.files) {
    const tokens = countExactTokens(file.content);

    if (file.kind === 'mcp-config' || file.kind === 'claude-settings') {
      files.push({
        relativePath: file.relativePath,
        kind: file.kind,
        scope: file.scope,
        loadMode: file.loadMode,
        tokens,
        alwaysOnTokens: 0,
        sizeBytes: file.sizeBytes,
        oversized: false,
      });
      continue;
    }

    let alwaysOnTokens = 0;
    let oversized = false;

    if (file.loadMode === 'always-on') {
      alwaysOnTokens = tokens;
      alwaysOnRuleTokens += tokens;
      oversized = tokens > OVERSIZED_RULE_THRESHOLD;
    } else if (file.kind === 'claude-skill') {
      const metaTokens = file.rawFrontmatter
        ? countExactTokens(file.rawFrontmatter)
        : DEFAULT_SKILL_METADATA_TOKENS;
      alwaysOnTokens = metaTokens;
      skillMetadataTokens += metaTokens;
      onDemandTokens += Math.max(0, tokens - metaTokens);
    } else {
      onDemandTokens += tokens;
    }

    files.push({
      relativePath: file.relativePath,
      kind: file.kind,
      scope: file.scope,
      loadMode: file.loadMode,
      tokens,
      alwaysOnTokens,
      sizeBytes: file.sizeBytes,
      oversized,
    });
  }

  const { servers: mcpServers, errors: mcpErrors } = parseMcpConfigs(
    discovery.files,
    discovery.rootDir,
  );

  const mcpOverheadTokens = mcpServers.reduce(
    (sum, server) => sum + (server.disabled ? 0 : server.estimatedTokens),
    0,
  );

  const totalStartupTokens = alwaysOnRuleTokens + skillMetadataTokens + mcpOverheadTokens;
  const contextPercent =
    contextWindow > 0 ? Number(((totalStartupTokens / contextWindow) * 100).toFixed(2)) : 0;

  return {
    summary: {
      encoding: 'cl100k_base',
      contextWindow,
      alwaysOnRuleTokens,
      skillMetadataTokens,
      onDemandTokens,
      mcpOverheadTokens,
      totalStartupTokens,
      contextPercent,
      files,
      mcpServers,
    },
    mcpErrors,
  };
}

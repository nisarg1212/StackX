export type ConfigScope = 'project' | 'user';

export type ConfigKind =
  | 'cursorrules'
  | 'cursor-mdc'
  | 'claude-md'
  | 'claude-skill'
  | 'agents-md'
  | 'mcp-config'
  | 'claude-settings';

export type LoadMode = 'always-on' | 'conditional' | 'on-demand' | 'config';

export interface MdcFrontmatter {
  name?: string;
  description?: string;
  globs?: string[];
  alwaysApply?: boolean;
}

export interface DiscoveredFile {
  path: string;
  relativePath: string;
  kind: ConfigKind;
  scope: ConfigScope;
  loadMode: LoadMode;
  sizeBytes: number;
  content: string;
  frontmatter?: MdcFrontmatter;
  rawFrontmatter?: string;
}

export interface McpParseError {
  file: string;
  error: string;
}

export interface DiscoveryResult {
  rootDir: string;
  includeUserConfig: boolean;
  files: DiscoveredFile[];
  mcpConfigParseErrors: McpParseError[];
}

export interface McpServerEntry {
  name: string;
  sourceFile: string;
  scope: ConfigScope;
  transport: 'stdio' | 'sse' | 'http' | 'unknown';
  command?: string;
  args?: string[];
  url?: string;
  envKeys: string[];
  disabled: boolean;
  estimatedTools: number;
  estimatedTokens: number;
  estimationSource: 'known-catalog' | 'default-heuristic';
}

export interface TokenAuditFile {
  relativePath: string;
  kind: ConfigKind;
  scope: ConfigScope;
  loadMode: LoadMode;
  tokens: number;
  alwaysOnTokens: number;
  sizeBytes: number;
  oversized: boolean;
}

export interface TokenAuditSummary {
  encoding: 'cl100k_base';
  contextWindow: number;
  alwaysOnRuleTokens: number;
  skillMetadataTokens: number;
  onDemandTokens: number;
  mcpOverheadTokens: number;
  totalStartupTokens: number;
  contextPercent: number;
  files: TokenAuditFile[];
  mcpServers: McpServerEntry[];
}

export interface DoctorWarning {
  code: string;
  severity: 'info' | 'warn' | 'error';
  message: string;
  file?: string;
}

export interface DoctorReport {
  version: string;
  targetDir: string;
  scannedUserConfig: boolean;
  durationMs: number;
  discoveredCount: number;
  mcpConfigParseErrors: McpParseError[];
  tokens: TokenAuditSummary;
  warnings: DoctorWarning[];
}

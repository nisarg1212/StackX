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

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';
export type Severity = 'info' | 'warn' | 'error';

export interface DriftIssue {
  code: 'DRIFT_MISSING_FILE' | 'DRIFT_MISSING_SCRIPT' | 'DRIFT_MISSING_PACKAGE';
  severity: 'warn';
  file: string;
  line: number;
  reference: string;
  message: string;
}

export interface ConflictOccurrence {
  file: string;
  line: number;
  endLine?: number;
  detail: string;
}

export interface ConflictIssue {
  code: 'CONFLICT_PACKAGE_MANAGER' | 'CONFLICT_DIRECTIVE' | 'CONFLICT_DUPLICATE_BLOCK';
  severity: 'warn';
  message: string;
  occurrences: ConflictOccurrence[];
  wastedTokens?: number;
}

export interface SecurityIssue {
  code: 'SEC_HARDCODED_SECRET' | 'SEC_UNPINNED_NPX' | 'SEC_PROMPT_INJECTION';
  severity: 'warn' | 'error';
  file: string;
  line: number;
  category: string;
  redactedMatch?: string;
  message: string;
}

export interface TopFix {
  priority: 'critical' | 'high' | 'medium';
  title: string;
  detail: string;
  estimatedTokenSavings?: number;
}

export interface DoctorWarning {
  code: string;
  severity: Severity;
  message: string;
  file?: string;
}

export interface DoctorReport {
  version: string;
  targetDir: string;
  scannedUserConfig: boolean;
  durationMs: number;
  grade: Grade;
  score: number;
  discoveredCount: number;
  mcpConfigParseErrors: McpParseError[];
  tokens: TokenAuditSummary;
  drift: DriftIssue[];
  conflicts: ConflictIssue[];
  security: SecurityIssue[];
  topFixes: TopFix[];
  warnings: DoctorWarning[];
}

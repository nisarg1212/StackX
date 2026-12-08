import * as path from 'node:path';
import { detectConflicts } from '../core/conflicts.js';
import { discoverConfigs } from '../core/discovery.js';
import { detectDrift } from '../core/drift.js';
import { computeScorecard } from '../core/scoring.js';
import { scanSecurity } from '../core/security.js';
import { auditTokens, DEFAULT_CONTEXT_WINDOW } from '../core/tokens.js';
import type { DoctorReport, DoctorWarning, Grade } from '../types.js';
import { createStyler, formatTokens, renderBar, shouldUseColor, type Styler } from '../utils/ansi.js';

export const CLI_VERSION = '0.1.0';

export interface DoctorOptions {
  targetDir?: string;
  includeUserConfig?: boolean;
  homeDir?: string;
  contextWindow?: number;
}

export async function runDoctor(options?: DoctorOptions): Promise<DoctorReport> {
  const startedAt = performance.now();
  const targetDir = path.resolve(options?.targetDir ?? process.cwd());
  const includeUserConfig = options?.includeUserConfig ?? true;
  const contextWindow = options?.contextWindow ?? DEFAULT_CONTEXT_WINDOW;

  const discovery = await discoverConfigs({
    rootDir: targetDir,
    includeUserConfig,
    homeDir: options?.homeDir,
  });

  const { summary, mcpErrors } = auditTokens(discovery, { contextWindow });
  const mcpConfigParseErrors = [...discovery.mcpConfigParseErrors, ...mcpErrors];

  const drift = await detectDrift(discovery);
  const conflicts = detectConflicts(discovery);
  const security = scanSecurity(discovery, summary.mcpServers);
  const { score, grade, topFixes } = computeScorecard({
    tokens: summary,
    drift,
    conflicts,
    security,
    mcpParseErrors: mcpConfigParseErrors,
  });

  const warnings: DoctorWarning[] = [];

  for (const err of mcpConfigParseErrors) {
    warnings.push({
      code: 'MCP_PARSE_ERROR',
      severity: 'error',
      message: `Failed to parse MCP config ${err.file}: ${err.error}`,
      file: err.file,
    });
  }

  for (const file of summary.files) {
    if (file.oversized) {
      warnings.push({
        code: 'OVERSIZED_RULE',
        severity: 'warn',
        message: `${file.relativePath} is ${formatTokens(file.tokens)} tokens (always-on > 1,500). Consider splitting into on-demand skills or glob-scoped rules.`,
        file: file.relativePath,
      });
    }
  }

  if (summary.contextPercent >= 20) {
    warnings.push({
      code: 'HIGH_CONTEXT_OVERHEAD',
      severity: 'error',
      message: `Startup overhead is ${formatTokens(summary.totalStartupTokens)} tokens (${summary.contextPercent}% of ${formatTokens(summary.contextWindow)} context window) before the first prompt.`,
    });
  } else if (summary.contextPercent >= 10) {
    warnings.push({
      code: 'HIGH_CONTEXT_OVERHEAD',
      severity: 'warn',
      message: `Startup overhead is ${formatTokens(summary.totalStartupTokens)} tokens (${summary.contextPercent}% of ${formatTokens(summary.contextWindow)} context window) before the first prompt.`,
    });
  }

  if (discovery.files.length === 0) {
    warnings.push({
      code: 'NO_CONFIG_FOUND',
      severity: 'info',
      message: 'No Cursor, Claude Code, or AGENTS.md config files were discovered.',
    });
  }

  const durationMs = Math.max(1, Math.round(performance.now() - startedAt));

  return {
    version: CLI_VERSION,
    targetDir,
    scannedUserConfig: includeUserConfig,
    durationMs,
    grade,
    score,
    discoveredCount: discovery.files.length,
    mcpConfigParseErrors,
    tokens: summary,
    drift,
    conflicts,
    security,
    topFixes,
    warnings,
  };
}

function colorizeGrade(c: Styler, grade: Grade, score: number): string {
  const label = `Grade ${grade} (${score}/100)`;
  if (grade === 'A' || grade === 'B') {
    return c.bold(c.green(label));
  }
  if (grade === 'C') {
    return c.bold(c.yellow(label));
  }
  return c.bold(c.red(label));
}

export function formatDoctorReport(
  report: DoctorReport,
  options?: { useColor?: boolean },
): string {
  const useColor = options?.useColor ?? shouldUseColor();
  const c = createStyler(useColor);
  const { tokens } = report;

  const lines: string[] = [];
  lines.push(
    `${c.bold(c.cyan(`stackx doctor v${report.version}`))}  ${colorizeGrade(c, report.grade, report.score)}  ${c.dim(`(${report.durationMs}ms)`)}`,
  );
  lines.push(
    `${c.dim('Target:')} ${report.targetDir}  ${c.dim('Scope:')} ${
      report.scannedUserConfig ? 'project + user (~)' : 'project only'
    }`,
  );
  lines.push('');

  const bar = renderBar(tokens.contextPercent, 28);
  const barColored =
    tokens.contextPercent >= 20
      ? c.red(bar)
      : tokens.contextPercent >= 10
        ? c.yellow(bar)
        : c.green(bar);

  lines.push(c.bold('Startup Context Overhead'));
  lines.push(
    `  ${barColored} ${c.bold(formatTokens(tokens.totalStartupTokens))} tokens (${tokens.contextPercent}% of ${formatTokens(tokens.contextWindow)})`,
  );
  lines.push(
    `  ${c.dim('Always-on rules:')} ${formatTokens(tokens.alwaysOnRuleTokens)}  ` +
      `${c.dim('Skill metadata:')} ${formatTokens(tokens.skillMetadataTokens)}  ` +
      `${c.dim('Active MCP est.:')} ${formatTokens(tokens.mcpOverheadTokens)}  ` +
      `${c.dim('On-demand pool:')} ${formatTokens(tokens.onDemandTokens)}`,
  );
  lines.push('');

  lines.push(c.bold(`Discovered Files (${report.discoveredCount})`));
  if (tokens.files.length === 0) {
    lines.push(`  ${c.dim('None found.')}`);
  } else {
    for (const file of tokens.files) {
      const scopeTag = file.scope === 'user' ? c.magenta('[user]') : c.dim('[proj]');
      const modeTag =
        file.loadMode === 'always-on'
          ? c.cyan('always-on')
          : file.loadMode === 'conditional'
            ? c.yellow('conditional')
            : file.loadMode === 'on-demand'
              ? c.green('on-demand')
              : c.gray('config');
      const oversizedTag = file.oversized ? ` ${c.red('[OVERSIZED >1,500]')}` : '';
      lines.push(
        `  ${scopeTag} ${file.relativePath} ${c.dim(`(${file.kind}, ${modeTag})`)} — ${formatTokens(file.tokens)} tokens${oversizedTag}`,
      );
    }
  }
  lines.push('');

  if (tokens.mcpServers.length > 0) {
    lines.push(c.bold(`MCP Servers (${tokens.mcpServers.length})`));
    for (const srv of tokens.mcpServers) {
      const status = srv.disabled ? c.gray('disabled') : c.green('active');
      const est = srv.disabled
        ? c.dim('0 tokens (disabled)')
        : `~${formatTokens(srv.estimatedTokens)} tokens (${srv.estimatedTools} tools, ${srv.estimationSource})`;
      lines.push(
        `  ${c.bold(srv.name)} ${c.dim(`[${srv.transport}]`)} ${status} ${c.dim(`(${srv.sourceFile})`)} — ${est}`,
      );
    }
    lines.push('');
  }

  lines.push(c.bold(`Rule Drift (${report.drift.length})`));
  if (report.drift.length === 0) {
    lines.push(`  ${c.green('✓')} No stale paths, scripts, or packages detected.`);
  } else {
    for (const d of report.drift) {
      lines.push(`  ${c.yellow('[WARN]')} ${c.dim(`${d.file}:${d.line}`)} ${d.message}`);
    }
  }
  lines.push('');

  lines.push(c.bold(`Conflicts & Duplicates (${report.conflicts.length})`));
  if (report.conflicts.length === 0) {
    lines.push(`  ${c.green('✓')} No conflicting directives or duplicate rule blocks.`);
  } else {
    for (const cf of report.conflicts) {
      const locs = cf.occurrences.map((o) => `${o.file}:${o.line} (${o.detail})`).join(', ');
      lines.push(`  ${c.yellow('[WARN]')} ${cf.message}`);
      lines.push(`         ${c.dim(locs)}`);
    }
  }
  lines.push('');

  lines.push(c.bold(`Security (${report.security.length})`));
  if (report.security.length === 0) {
    lines.push(`  ${c.green('✓')} No hardcoded secrets, unpinned npx MCPs, or prompt-injection patterns.`);
  } else {
    for (const sec of report.security) {
      const badge = sec.severity === 'error' ? c.red('[ERROR]') : c.yellow('[WARN]');
      lines.push(`  ${badge} ${c.dim(`${sec.file}:${sec.line}`)} ${sec.message}`);
    }
  }
  lines.push('');

  if (report.warnings.length > 0) {
    lines.push(c.bold(`Audit Notices (${report.warnings.length})`));
    for (const w of report.warnings) {
      const badge =
        w.severity === 'error'
          ? c.red('[ERROR]')
          : w.severity === 'warn'
            ? c.yellow('[WARN]')
            : c.cyan('[INFO]');
      lines.push(`  ${badge} ${w.message}`);
    }
    lines.push('');
  }

  if (report.topFixes.length > 0) {
    lines.push(c.bold('Top Fixes'));
    report.topFixes.forEach((fix, index) => {
      const prio =
        fix.priority === 'critical'
          ? c.red(`[${fix.priority}]`)
          : fix.priority === 'high'
            ? c.yellow(`[${fix.priority}]`)
            : c.cyan(`[${fix.priority}]`);
      const savings =
        fix.estimatedTokenSavings && fix.estimatedTokenSavings > 0
          ? ` ${c.green(`(~${formatTokens(fix.estimatedTokenSavings)} tokens saved)`)}`
          : '';
      lines.push(`  ${index + 1}. ${prio} ${c.bold(fix.title)}${savings}`);
      lines.push(`     ${c.dim(fix.detail)}`);
    });
    lines.push('');
  }

  lines.push(c.dim('stackxapp.com — local-first AI stack doctor (zero telemetry)'));

  return lines.join('\n');
}

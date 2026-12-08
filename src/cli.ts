#!/usr/bin/env node
import * as fs from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { CLI_VERSION, formatDoctorReport, runDoctor } from './commands/doctor.js';
import { formatSyncResult, runSync } from './commands/sync.js';
import {
  formatProfileList,
  formatUseResult,
  listProfiles,
  runUse,
  saveProfile,
} from './commands/use.js';
import { applyDoctorFixes, formatFixPreview, planDoctorFixes } from './core/fixer.js';
import { shouldUseColor } from './utils/ansi.js';

function printUsage(): void {
  console.log(`stackx v${CLI_VERSION} — Audit, fix, and sync your AI coding configs locally.

Usage:
  stackx [doctor] [dir] [options]
  stackx doctor [dir] --fix [--yes] [--dry-run]
  stackx sync [dir] [--from <file>] [--dry-run] [--force]
  stackx use <profile> [dir]
  stackx use --list [dir]
  stackx use --save <name> --servers <a,b> [dir]

Options:
  --fix                               Preview & apply safe auto-fixes
  -y, --yes                           Apply --fix changes without prompting
  --dry-run                           Preview changes without writing files
  --force                             Overwrite non-synced files during sync
  --from <file>                       Primary source file for stackx sync
  --list                              List saved MCP profiles
  --save <name>                       Save a custom MCP profile
  --servers <a,b>                     Comma-separated server names for --save
  --json                              Output machine-readable JSON
  --project-only, --no-user           Scan only project-level configs (skip ~/)
  --context-window <tokens>           Context window size (default: 200000)
  --no-color                          Disable colored output
  -h, --help                          Show this help message
  -v, --version                       Show version`);
}

async function promptConfirm(question: string): Promise<boolean> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(question);
    const trimmed = answer.trim().toLowerCase();
    return trimmed === 'y' || trimmed === 'yes';
  } finally {
    rl.close();
  }
}

async function handleDoctor(
  targetDir: string | undefined,
  values: Record<string, unknown>,
  useColor: boolean,
): Promise<void> {
  if (values.fix) {
    const plan = await planDoctorFixes({ targetDir: targetDir ?? process.cwd() });

    if (values.json && (values['dry-run'] || values.yes)) {
      if (values['dry-run']) {
        console.log(JSON.stringify({ dryRun: true, plan }, null, 2));
        return;
      }
      const applied = await applyDoctorFixes(plan);
      console.log(JSON.stringify({ dryRun: false, plan, ...applied }, null, 2));
      return;
    }

    console.log(formatFixPreview(plan, { useColor }));
    if (plan.edits.length === 0) {
      return;
    }
    if (values['dry-run']) {
      console.log('Dry run — no files were modified.');
      return;
    }

    let confirmed = Boolean(values.yes);
    if (!confirmed) {
      if (!process.stdin.isTTY) {
        console.log('Non-interactive terminal detected. Re-run with --yes to apply fixes.');
        return;
      }
      confirmed = await promptConfirm(`Apply ${plan.edits.length} file change(s)? [y/N] `);
    }

    if (!confirmed) {
      console.log('Aborted — no files were modified.');
      return;
    }

    const { appliedFiles } = await applyDoctorFixes(plan);
    console.log(`Applied fixes to: ${appliedFiles.join(', ')}`);
    return;
  }

  let contextWindow: number | undefined;
  if (typeof values['context-window'] === 'string') {
    const parsed = Number(values['context-window']);
    if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isInteger(parsed)) {
      console.error(
        `Invalid --context-window value: '${values['context-window']}'. Expected a positive integer.`,
      );
      process.exitCode = 1;
      return;
    }
    contextWindow = parsed;
  }

  const includeUserConfig = !(Boolean(values['project-only']) || Boolean(values['no-user']));
  const report = await runDoctor({
    targetDir,
    includeUserConfig,
    contextWindow,
  });

  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(formatDoctorReport(report, { useColor }));
}

async function handleSync(
  targetDir: string | undefined,
  values: Record<string, unknown>,
  useColor: boolean,
): Promise<void> {
  const result = await runSync({
    targetDir,
    from: typeof values.from === 'string' ? values.from : undefined,
    dryRun: Boolean(values['dry-run']),
    force: Boolean(values.force),
  });

  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log(formatSyncResult(result, { useColor }));
}

async function handleUse(
  positionals: string[],
  values: Record<string, unknown>,
  useColor: boolean,
): Promise<void> {
  if (values.list) {
    const data = await listProfiles({ targetDir: positionals[1] });
    if (values.json) {
      console.log(JSON.stringify(data, null, 2));
      return;
    }
    console.log(formatProfileList(data, { useColor }));
    return;
  }

  if (typeof values.save === 'string') {
    const serversRaw = typeof values.servers === 'string' ? values.servers : '';
    const servers = serversRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const saved = await saveProfile({
      targetDir: positionals[1],
      name: values.save,
      servers,
    });
    if (values.json) {
      console.log(JSON.stringify(saved, null, 2));
      return;
    }
    console.log(
      `Saved profile '${saved.profile.name}' (${saved.profile.serverCount} servers, ~${saved.profile.estimatedTokens} tokens).`,
    );
    return;
  }

  const profile = positionals[1];
  const targetDir = positionals[2];
  if (!profile) {
    console.error('Missing profile name. Usage: stackx use <profile> [dir] or stackx use --list');
    process.exitCode = 1;
    return;
  }

  const result = await runUse({ targetDir, profile });
  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log(formatUseResult(result, { useColor }));
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    strict: false,
    allowPositionals: true,
    options: {
      fix: { type: 'boolean', default: false },
      yes: { type: 'boolean', short: 'y', default: false },
      'dry-run': { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      from: { type: 'string' },
      list: { type: 'boolean', default: false },
      save: { type: 'string' },
      servers: { type: 'string' },
      json: { type: 'boolean', default: false },
      'project-only': { type: 'boolean', default: false },
      'no-user': { type: 'boolean', default: false },
      'context-window': { type: 'string' },
      'no-color': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });

  if (values.help) {
    printUsage();
    return;
  }

  if (values.version) {
    console.log(CLI_VERSION);
    return;
  }

  const useColor = shouldUseColor(Boolean(values['no-color']));
  const firstPos = positionals[0];

  if (firstPos === 'sync') {
    await handleSync(positionals[1], values, useColor);
    return;
  }

  if (firstPos === 'use') {
    await handleUse(positionals, values, useColor);
    return;
  }

  if (!firstPos || firstPos === 'doctor') {
    const targetDir = firstPos === 'doctor' ? positionals[1] : undefined;
    await handleDoctor(targetDir, values, useColor);
    return;
  }

  if (firstPos.includes('/') || firstPos.includes('\\') || firstPos === '.' || fs.existsSync(firstPos)) {
    await handleDoctor(firstPos, values, useColor);
    return;
  }

  console.error(`Unknown command or missing directory: '${firstPos}'`);
  printUsage();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { CLI_VERSION, formatDoctorReport, runDoctor } from './commands/doctor.js';
import { shouldUseColor } from './utils/ansi.js';

function printUsage(): void {
  console.log(`stackx v${CLI_VERSION} — Audit, fix, and sync your AI coding configs locally.

Usage:
  stackx [doctor] [dir] [options]
  stackx sync                         (coming in v0.1 Day 3)
  stackx use <profile>                (coming in v0.1 Day 3)

Options:
  --json                              Output machine-readable JSON
  --project-only, --no-user           Scan only project-level configs (skip ~/)
  --context-window <tokens>           Context window size (default: 200000)
  --no-color                          Disable colored output
  -h, --help                          Show this help message
  -v, --version                       Show version`);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    strict: false,
    allowPositionals: true,
    options: {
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

  const firstPos = positionals[0];
  let command = 'doctor';
  let targetDir: string | undefined;

  if (firstPos === 'doctor') {
    command = 'doctor';
    targetDir = positionals[1];
  } else if (firstPos === 'sync' || firstPos === 'use') {
    console.log(`Command '${firstPos}' is scheduled for v0.1 Day 3.`);
    return;
  } else if (firstPos && !firstPos.includes('/') && !firstPos.includes('\\') && firstPos !== '.') {
    // Check if it's a known command or a directory path; if it doesn't exist as a dir, treat unknown command clearly
    const fs = await import('node:fs');
    if (fs.existsSync(firstPos)) {
      command = 'doctor';
      targetDir = firstPos;
    } else {
      console.error(`Unknown command or missing directory: '${firstPos}'`);
      printUsage();
      process.exitCode = 1;
      return;
    }
  } else if (firstPos) {
    command = 'doctor';
    targetDir = firstPos;
  }

  if (command !== 'doctor') {
    printUsage();
    process.exitCode = 1;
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

  const useColor = shouldUseColor(Boolean(values['no-color']));
  console.log(formatDoctorReport(report, { useColor }));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

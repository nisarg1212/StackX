# stackx

Local-first CLI to audit, fix, and sync AI coding configs (Cursor, Claude Code, Codex/Agents) with zero telemetry.

## Quick Start

```bash
npx stackx doctor
```

## Commands & Flags

- `stackx doctor [dir]` (default command)
  - `--json` — Emit machine-readable JSON report
  - `--project-only` / `--no-user` — Scan only project-level files (skip `~/` configs)
  - `--context-window <n>` — Context window size for percentage calculation (default: `200000`)
  - `--no-color` — Disable ANSI color output

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

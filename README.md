# <img src="https://raw.githubusercontent.com/nisarg1212/StackX/main/assets/logo.png" alt="StackX" width="28" height="28" align="absmiddle" /> stackx

[![CI](https://github.com/nisarg1212/StackX/actions/workflows/ci.yml/badge.svg)](https://github.com/nisarg1212/StackX/actions/workflows/ci.yml) · **v0.1.0** · [npm](https://www.npmjs.com/package/stackx) · [Interactive Demo (stackxapp.com/cli)](https://stackxapp.com/cli) · **MIT** · **0 runtime deps** · **Zero telemetry**

[Commands](#what-it-does-4-commands) · [7-Repo Audit](#tested-on-7-open-source-ai-repositories) · [Why stackx?](#why-stackx) · [Reference](#command-reference) · [CI](#github-actions-ci) · [Privacy](#privacy--security)

**Your `CLAUDE.md`, `.cursorrules`, and MCP configs silently rot.**
Always-on MCP servers burn 20%+ of your context window before prompt #1, dead paths and deleted scripts make coding agents quietly improvise unreviewed commands, and raw API keys sneak into `mcp.json`.

`stackx` audits, fixes, and switches profiles across **Cursor**, **Claude Code**, and **Codex / `AGENTS.md`** in **~35ms** — 100% local, zero network calls.

```bash
npx stackx doctor
```

**Or paste straight into Claude Code / Cursor / Codex:**

```text
Run `npx -y stackx@latest doctor --json` on this repository and analyze the output.
1. Show my Grade, startup token overhead (rules + MCPs), stale/drifted paths or scripts, conflicts, and any security findings.
2. Recommend the highest-impact fixes (`npx stackx doctor --fix`, `npx stackx use minimal`, or `npx stackx sync`).
3. Ask for my confirmation before modifying any files, and ask if I want to add a 1-line `npx stackx doctor` check to GitHub Actions CI or `CLAUDE.md`.
```

**Or install as a Claude Code / Agent Skill:** [`skills/stackx/SKILL.md`](skills/stackx/SKILL.md) (`npx skills add nisarg1212/StackX`, or copy into `~/.claude/skills/stackx/SKILL.md`).

![StackX CLI Demo](https://raw.githubusercontent.com/nisarg1212/StackX/main/assets/stackx-demo.gif)

---

## What It Does (4 Commands)

| Command | What it solves |
| :--- | :--- |
| `npx stackx doctor` | Audits startup context overhead (rules + MCP schemas), dead paths/scripts/packages, cross-editor conflicts, hardcoded secrets, and `SKILL.md` prompt injections in ~35ms |
| `npx stackx doctor --fix` | Extracts raw keys in `mcp.json`/rules into `.env.example` + `${env:VAR_NAME}` placeholders and removes duplicate rule blocks (redacted diff preview + confirmation) |
| `npx stackx use minimal` | Snapshots active MCPs and disables heavy servers (`playwright`, `github`, etc.) in 1s — restore anytime with `npx stackx use full` |
| `npx stackx sync` | Keeps `CLAUDE.md`, `.cursor/rules/*.mdc`, and `AGENTS.md` in sync from one source file without overwriting hand-written files |

---

## Tested on 7 Open-Source AI Repositories

Real measurements run locally with `npx stackx doctor --project-only --json` on shallow clones:

![Startup Context Overhead Across 7 Major AI Repos](https://raw.githubusercontent.com/nisarg1212/StackX/main/assets/x-7repo-audit-card.png)

> **Methodology notes:** Path-scoped rules (`openai/codex`: 0 always-on / 1,391 on-demand pool) and on-demand skills (`continuedev/continue`: 33 always-on / 2,005 on-demand pool) are tracked separately from unconditional startup tokens. MCP tool-schema overhead is estimated locally from known server profiles so `doctor` stays instant without spawning untrusted servers. On monorepos (`continue`, `vercel/ai`), `v0.1.0` checks scripts against root `package.json` only.

<details>
<summary>View sample terminal output (Before: 40,889 tokens / Grade F → After: 1,890 tokens / Grade A)</summary>

```text
stackx doctor v0.1.0  Grade F (0/100)  (45ms)
Target: /path/to/repo  Scope: project only

Startup Context Overhead
  ██████░░░░░░░░░░░░░░░░░░░░░░ 40,889 tokens (20.44% of 200,000)
  Always-on rules: 2,021  Skill metadata: 18  Active MCP est.: 38,850  On-demand pool: 124

Rule Drift (5)
  [WARN] .cursorrules:4 Script 'migrate:legacy' (from 'npm run migrate:legacy') is missing in package.json.
  [WARN] .cursorrules:5 Referenced path 'src/legacy/auth.ts' does not exist on disk.
  [WARN] CLAUDE.md:5 Referenced package 'moment' is not listed in package.json.

Conflicts & Duplicates (2)
  [WARN] Conflicting package managers referenced across rule files: npm, pnpm, yarn.
  [WARN] Duplicate rule block repeated across 2 files (~110 wasted tokens).

Security (13)
  [ERROR] .claude/skills/untrusted-helper/SKILL.md:9 Suspicious instruction-override pattern detected.
  [ERROR] .cursor/mcp.json:7 Hardcoded GitHub token (ghp_s****0000) detected. Move to environment variable placeholder.
  [WARN]  .cursor/mcp.json:3 MCP server 'github' runs unpinned package '@modelcontextprotocol/server-github'.

Top Fixes
  1. [critical] Extract 4 hardcoded secrets to .env
     Replace raw tokens in .cursor/mcp.json, .cursorrules with ${env:VAR_NAME} placeholders.
  2. [critical] Review 3 suspicious prompt-injection patterns
     Inspect untrusted instructions in .claude/skills/untrusted-helper/SKILL.md before running agents.
  3. [high] Trim always-on MCP servers with a minimal profile (~16,800 tokens saved)
     Active MCPs burn ~38,850 tokens/turn. Disable or profile github (~9,100), playwright (~7,700).

stackxapp.com — local-first AI stack doctor (zero telemetry)
```

</details>

---

## Why `stackx`?

Most tools only handle one slice (syncing rules, linting Cursor `.mdc`, or checking paths). `stackx` covers the full local AI config stack in one zero-dependency CLI:

| Capability | `stackx` | Rule Syncers *(e.g. `rulesync`)* | Single-Editor Linters *(e.g. `cursor-doctor`)* | Drift-Only Checkers *(e.g. `driftlint`)* |
| :--- | :---: | :---: | :---: | :---: |
| **Startup MCP + rule token audit** | Yes | — | Partial | — |
| **Dead path / script / package drift** | Yes | — | Partial | Yes |
| **Hardcoded secrets & `SKILL.md` injection scan** | Yes | — | — | — |
| **1-command MCP profile toggle (`use minimal`)** | Yes | — | — | — |
| **Auto-fix (`--fix`) & cross-editor `sync`** | Yes | Sync only | — | — |
| **0 runtime deps · ~35ms local · no telemetry** | Yes | — | — | Yes |

---

## Command Reference

```bash
# 1. Audit (read-only)
npx stackx doctor                                  # Project + user (~/) configs
npx stackx doctor --project-only                   # Current repo only
npx stackx doctor --json                           # Machine-readable JSON

# 2. Safe auto-fix (extracts hardcoded keys to .env.example, dedupes rules)
npx stackx doctor --fix                            # Redacted diff preview + confirm
npx stackx doctor --fix --dry-run                  # Preview only
npx stackx doctor --fix --yes                      # Non-interactive

# 3. MCP profile switching (auto-backs up to .stackx/backups/)
npx stackx use --list                              # List profiles & token overhead
npx stackx use minimal                             # Cut heavy MCPs (~20k-38k tok/turn)
npx stackx use full                                # Restore all snapshotted MCPs
npx stackx use --save backend --servers postgres,supabase
npx stackx use backend

# 4. Cross-editor rule sync (Cursor, Claude Code, Codex / AGENTS.md)
npx stackx sync                                    # Auto-detect primary source
npx stackx sync --from CLAUDE.md --dry-run         # Preview sync
npx stackx sync --force                            # Overwrite hand-written targets
```

---

## GitHub Actions CI

Catch drifted rules and leaked keys on every PR:

```yaml
- name: Audit AI coding configs
  run: npx -y stackx doctor --project-only --json > stackx-report.json
```

---

## Privacy & Security

- **100% local:** Reads files on your machine only — never uploads rules, prompts, or MCP configs.
- **Zero telemetry, zero network calls:** Works completely offline once cached.
- **Zero runtime dependencies:** Single bundled ESM CLI.
- **Secrets always redacted:** Hardcoded tokens are masked (`sk-st****7890`) in terminal output, JSON reports, and `--fix` diffs.

---

## Development

```bash
npm install
npm run typecheck && npm run build && npm test
```

[stackxapp.com/cli](https://stackxapp.com/cli) · [npm](https://www.npmjs.com/package/stackx) · [Issues](https://github.com/nisarg1212/StackX/issues) · MIT License

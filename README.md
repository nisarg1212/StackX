# <img src="https://raw.githubusercontent.com/nisarg1212/StackX/main/assets/logo.png" alt="StackX" width="28" height="28" align="absmiddle" /> stackx

**v0.1.0** · [npm](https://www.npmjs.com/package/stackx) · [Website (stackxapp.com/cli)](https://stackxapp.com/cli) · **MIT License** · **Zero Telemetry**

**Stop burning 20%+ of your context window before your first prompt.**

`stackx` is a fast, 100% local CLI that audits, fixes, and syncs your AI coding configs across **Cursor**, **Claude Code**, and **Codex / AGENTS.md**.

```bash
npx stackx doctor
```

**Or paste directly into Claude Code / Cursor / Codex:**

```text
Run `npx -y stackx@latest doctor --json` on this repository and analyze the full output.
1. Show my Grade, exact startup token overhead (rules + MCPs), stale/drifted paths, conflicts, and any security findings.
2. Recommend the highest-impact fixes using `npx stackx doctor --fix` (secrets/duplicates), `npx stackx use minimal` (cut heavy MCP tokens), or `npx stackx sync` (align Cursor/Claude/Codex rules).
3. Ask for my confirmation before modifying any files, and ask if I want to add a 1-line `npx stackx doctor` check to GitHub Actions CI or `CLAUDE.md` so rule drift and leaked keys don't creep back in.
```

![StackX CLI Demo](https://raw.githubusercontent.com/nisarg1212/StackX/main/assets/stackx-demo.gif)

### Before vs. After (Real Token & Safety Impact)

| Metric (Sample SaaS Repo) | Before (`doctor`) | After (`use minimal` + `--fix`) |
| :--- | :--- | :--- |
| **Startup context burned per prompt** | `40,889 tokens` (20.44%) | `1,890 tokens` (0.95%) — **~38,850 tokens saved every turn** |
| **Always-on heavy MCP servers** | 6 active (`github`, `playwright`, etc.) | 0 (`npx stackx use minimal` · restore anytime with `use full`) |
| **Hardcoded secrets in `mcp.json` / rules** | 4 exposed keys (`ghp_`, `sk-`, JWT) | 0 (extracted to `.env.example` + `${env:VAR_NAME}`) |
| **Stale / drifted rule references** | 5 broken paths, scripts & packages | Caught with exact `file:line` in 35ms |
| **Stack Health Grade** | **F (0/100)** | **A (96/100)** |

### Tested on 7 Open-Source AI Repositories

Real startup context overhead and rule-drift measurements (`npx stackx doctor --project-only --json` on shallow clones):

![Startup Context Overhead Across 7 Major AI Repos](https://raw.githubusercontent.com/nisarg1212/StackX/main/assets/x-7repo-audit-card.png)

| Repository | AI Files | Startup Tokens | Rule Drift | Grade | Scan |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`openai/codex`** | 5 (`AGENTS.md`, scoped) | **0** (1,391 on-demand) | 0 | **A (100)** | 696ms |
| **`anthropics/claude-code`** | 1 (`CLAUDE.md`) | **544** | 0 | **A (100)** | 404ms |
| **`astral-sh/uv`** | 1 (`AGENTS.md`) | **818** | 0 | **A (100)** | 245ms |
| **`cline/cline`** | 4 | **1,481** | 18 | **B (80)** | 245ms |
| **`continuedev/continue`** | 2 (`SKILL.md` + `AGENTS.md`) | **33** (on-demand) | 20 | **B (80)** | 233ms |
| **`vercel/ai`** | 5 | **3,667** | 25 | **D (64)** | 836ms |
| **`modelcontextprotocol/servers`** | 15 | **17,253** (8.63%) | 16 | **F (27)** | 202ms |

AI rule files and MCP configs silently rot over time:
- **Token bloat:** Always-on `.cursorrules`, `CLAUDE.md`, and 6+ active MCP servers eat 30k–45k tokens per turn.
- **Rule drift:** Rules reference deleted files, renamed `package.json` scripts, and uninstalled packages.
- **Cross-editor divergence:** Cursor, Claude Code, and `AGENTS.md` contradict each other (`npm` vs `pnpm` vs `yarn`) and duplicate blocks.
- **Security leaks:** Hardcoded API keys in `mcp.json`, unpinned `npx -y` servers, and prompt-injection strings in third-party `SKILL.md` files.

### Why `stackx`?

Most tools in this space solve only one slice (just syncing rules, just linting Cursor `.mdc`, or just checking dead paths). `stackx` audits, fixes, and switches profiles across your entire local AI stack in one 35ms command:

| Capability | `stackx` | Rule Syncers *(e.g. `rulesync`)* | Single-Editor Linters *(e.g. `cursor-doctor`)* | Drift-Only Checkers *(e.g. `driftlint`)* |
| :--- | :---: | :---: | :---: | :---: |
| **Startup MCP + rule token audit** | Yes | — | Partial | — |
| **Dead path / script / package drift** | Yes | — | Partial | Yes |
| **Hardcoded secrets & `SKILL.md` injection scan** | Yes | — | — | — |
| **1-command MCP profile toggle (`use minimal`)** | Yes | — | — | — |
| **Auto-fix (`--fix`) & cross-editor `sync`** | Yes | Sync only | — | — |
| **Zero runtime deps · ~35ms local · no telemetry** | Yes | — | — | Yes |

---

## Real Output (`npx stackx doctor`)

<details>
<summary>View sample terminal output</summary>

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

## Commands

### 1. Audit your AI stack (`doctor`)
```bash
npx stackx doctor                  # Audit project + user (~/) configs
npx stackx doctor --project-only   # Audit only the current repository
npx stackx doctor --json           # Machine-readable JSON output
```

### 2. Safe interactive auto-fix (`doctor --fix`)
Extracts hardcoded secrets in `mcp.json` into `.env.example` + `${env:VAR_NAME}` placeholders and removes exact duplicate rule blocks — always showing a redacted diff preview and asking confirmation first:
```bash
npx stackx doctor --fix            # Interactive diff preview + confirmation
npx stackx doctor --fix --dry-run  # Preview changes without writing
npx stackx doctor --fix --yes      # Apply non-interactively
```

### 3. Switch MCP profiles in 1 second (`use`)
First run snapshots your active MCP configs into `.stackx/profiles.json` with automatic backups in `.stackx/backups/`:
```bash
npx stackx use --list                              # Show saved profiles & token overhead
npx stackx use minimal                             # 0 heavy MCPs (cut 20k+ tokens/turn)
npx stackx use full                                # Restore all snapshotted MCPs
npx stackx use --save backend --servers postgres,supabase
npx stackx use backend
```

### 4. Keep Cursor, Claude Code & Codex in sync (`sync`)
Reads your primary instruction file (`CLAUDE.md`, `.cursor/rules/*.mdc`, `AGENTS.md`, or `--from <file>`) and generates/updates counterpart files with a clear header banner:
```bash
npx stackx sync                    # Sync from primary source (protects hand-written files)
npx stackx sync --from CLAUDE.md   # Explicit source file
npx stackx sync --dry-run          # Preview without writing
npx stackx sync --force            # Overwrite existing hand-written targets
```

---

## GitHub Actions CI

```yaml
- name: Audit AI coding configs
  run: npx -y stackx doctor --project-only --json > stackx-report.json
```

---

## Privacy & Security

- **100% local:** Scans files on your machine only.
- **Zero telemetry, zero network calls:** Never uploads rules, prompts, or MCP configs.
- **Zero runtime dependencies:** Single bundled ESM CLI (`< 1.5s` startup).
- **Secrets always redacted:** Hardcoded tokens are masked (`sk-st****7890`) in terminal output, `--json` reports, and `--fix` diffs.

---

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

## Links

- **CLI Hub:** https://stackxapp.com/cli
- **npm:** https://www.npmjs.com/package/stackx
- **GitHub:** https://github.com/nisarg1212/StackX

MIT License · [stackxapp.com](https://stackxapp.com)

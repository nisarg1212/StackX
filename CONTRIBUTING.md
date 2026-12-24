# Contributing to StackX

Thanks for looking into contributing. StackX is an early-stage (`0.1.x`), solo-maintained project, so small, focused pull requests are much easier to review and merge than large rewrites.

## Prerequisites

- **Running the built CLI:** Node.js `>=18.3.0`
- **Building and running tests locally:** Node.js `>=22.18` or `24.11+` (required by `tsup` v9 and `vitest` v4 in `devDependencies`)

## Local Setup

```bash
git clone https://github.com/nisarg1212/StackX.git
cd StackX
npm install
```

## Scripts & Running Locally

```bash
npm run typecheck    # TypeScript check (tsc --noEmit)
npm run build        # Bundle CLI to dist/cli.js (tsup)
npm run dev          # Watch mode build (tsup --watch)
npm test             # Run unit & CLI tests once (vitest run)
npm run test:watch   # Watch mode tests (vitest)
```

Run the locally built CLI against any directory:

```bash
npm run build
node dist/cli.js --help
node dist/cli.js doctor --project-only
```

## What's Welcome vs. Out of Scope

**Welcome:**
- Bug fixes, especially false positives/negatives in config discovery, rule drift, or secret detection
- Support for additional local AI editor / MCP config paths
- Tests covering edge cases (monorepos, Windows/macOS/Linux path differences, malformed configs)
- Clearer CLI output and documentation fixes

**Out of scope (for now):**
- Telemetry, analytics, or network calls during default `doctor` scans
- Heavy runtime dependencies (the published CLI targets zero runtime dependencies)
- Features requiring cloud accounts or external API keys

If you want to work on something non-trivial, open an issue first so we can align on scope before you spend time writing code.

## Pull Request Expectations

1. Keep changes focused on one issue or feature.
2. Add or update tests in `test/` for behavior changes or bug fixes.
3. Make sure all checks pass before opening a PR:
   ```bash
   npm run typecheck && npm run build && npm test
   ```
4. Use short, conventional-style commit messages when possible (e.g., `fix: ...`, `feat: ...`, `docs: ...`, `test: ...`).

## Security Reports

Please do not open public issues for security vulnerabilities. Follow [SECURITY.md](SECURITY.md) to report them privately.

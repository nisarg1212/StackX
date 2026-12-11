# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.1.x` | Yes |

## Security & Privacy Design

`stackx` is built to run safely inside private production repositories:

- **100% local execution:** Zero telemetry, zero analytics, and zero outbound network calls.
- **Zero runtime dependencies:** Distributed as a single bundled ESM CLI.
- **Secret redaction:** Hardcoded API keys and tokens discovered during `doctor` audits are always masked (e.g., `ghp_s****0000`, `sk-st****7890`) in terminal output, `--json` reports, and `--fix` diff previews.
- **Safe local backups:** `stackx use` stores automatic snapshots under `.stackx/backups/` and never alters or transmits credential values.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub Security Advisories:
- https://github.com/nisarg1212/StackX/security/advisories/new

We aim to acknowledge reports within 48 hours and release a fix as quickly as possible.

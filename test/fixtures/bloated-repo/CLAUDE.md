# Project Instructions (CLAUDE.md)

## Setup & Commands
Use `pnpm install` to install dependencies.
Check `src/services/billing.ts` before modifying checkout flows, and use `moment` for date formatting.

## Duplicate Architecture Rules
- Every HTTP route handler must validate request payloads, normalize error responses into `{ error: { code, message, requestId } }`, log structured JSON events with correlation IDs, and enforce strict rate limits on unauthenticated endpoints.
- Never return raw database errors to API consumers; map constraint violations to HTTP 409 and missing records to HTTP 404 with deterministic error codes.
- All background jobs must be idempotent, support exponential backoff with jitter, and emit metrics for queue depth, processing latency, and dead-letter counts.

## Additional Notes
- Keep `src/app.ts` minimal and delegate domain logic to service modules.
- Document breaking API changes in release notes before merging.

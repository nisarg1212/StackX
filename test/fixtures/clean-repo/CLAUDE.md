# Clean Fixture App

## Stack & Commands
- Package manager: `pnpm`
- Run tests: `pnpm test`
- Typecheck: `pnpm typecheck`
- Build: `pnpm build`

## Key Files
- Entrypoint: `src/index.ts`
- Formatting helpers: `src/utils/format.ts`

## Coding Standards
- Keep functions small and pure where possible.
- Validate external inputs using `zod` schemas at module boundaries.
- Prefer explicit TypeScript return types on exported functions.

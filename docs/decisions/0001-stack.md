# 0001. Application stack

Status: proposed (confirm or change at the plan gate of prompt 1)

## Context

Single-user PWA, mobile first, runs on one small droplet, must stay maintainable for years, built mostly by Claude Code.

## Decision

TypeScript end to end. SvelteKit with `adapter-node` (UI and server in one deployable), `@vite-pwa/sveltekit` for the manifest and service worker, Drizzle ORM with committed SQL migrations, zod or valibot for validation, Vitest and Playwright for tests, ESLint and Prettier.

## Alternatives considered

- Next.js: heavier, more moving parts for a single-user app, PWA support less direct.
- Separate SPA plus API: two deployables and an extra auth surface for no benefit here.
- Python (FastAPI) plus a JS front end: two languages to maintain.

## Consequences

One container, one language, small bundles. The team of one needs to know SvelteKit conventions; Claude Code handles that well. If SvelteKit is swapped, only `docs/ARCHITECTURE.md` and the commands in `CLAUDE.md` change, the data model and deployment stay the same.

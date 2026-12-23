# abs-norm

## Purpose

Self-hosted Audiobookshelf custom metadata provider and RSS feed for Norm Macdonald Live. Serves episode metadata from `data/norm-macdonald-live.json` on port `8042` (configurable via `PORT` and `PUBLIC_BASE_URL`).

## Endpoints

- `GET /search`: Audiobookshelf custom podcast metadata provider search.
- `GET /rss/norm-macdonald-live.xml`: Direct RSS feed export.
- `GET /healthz`: Health probe returning `{"ok":true}`.

## Commands

Run project tasks inside the flake dev shell via `make` (wraps `nix develop "path:$(CURDIR)" -c ...`):

- `make install`: install Node dependencies (`npm ci`).
- `make lint`: syntax-check sources (`node --check`).
- `make test`: run unit, integration, and smoke tests (`npm test`).
- `make test-unit`: run Vitest unit suite (`vitest run tests/unit`).
- `make test-integration`: run Vitest integration suite (`vitest run tests/integration`).
- `make test-smoke`: start server on `SMOKE_PORT` (default `18042`) and verify endpoints.
- `make dev` / `make start`: run server in watch or standard mode.
- `make scrape`: rebuild `data/norm-macdonald-live.json` from upstream sources.

Direct Vitest invocation:

```sh
nix develop --no-update-lock-file "path:." -c npx vitest run
```

## Checks and landing

Work in a linked worktree (`wt switch --create <branch> --no-cd`), keep `make lint && make test` green, and land signed Conventional Commits via `wt merge`.

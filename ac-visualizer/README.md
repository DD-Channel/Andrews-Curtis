# ACC Route Workbench

React + Vite + TypeScript workspace for exploring, branching, comparing, replaying, and exporting rank-2 Andrews–Curtis (`ac-r2-v1`) simplification routes. Stable AC challenges are visible but intentionally read-only in this first release.

The workbench uses the direct-manipulation UI specified in
[docs/direct-manipulation-ui.md](docs/direct-manipulation-ui.md): fixed-width generator tokens,
trace-backed hover/focus previews for all 14 AC moves, an optional ring projection, and direct
single-click application. The route graph, IndexedDB schema, and Discovery TXT format remain
compatible with the earlier workspace.

## Development

Requires Node.js 22+ and pnpm 10.

```sh
pnpm install
pnpm dev
pnpm test
pnpm test:e2e
pnpm build
pnpm format:check
```

`predev` and `prebuild` run the offline data preparation step automatically. Workspaces are versioned and autosaved in the browser's IndexedDB; they never write repository files.

## Data lifecycle

Runtime code reads only committed files in `data/`. The single cross-directory adapter is `scripts/prepare-data.ts`:

```sh
pnpm data:prepare        # atomically regenerate data/
pnpm data:check          # regenerate in a temporary directory and byte-compare
pnpm data:refresh-status # refresh the committed SAIR snapshot, then regenerate
```

Normal preparation and builds do not use the network. Status refresh requires `SAIR_API_KEY` in the process environment; the key is sent only as a bearer header and is never written or logged. A failed refresh leaves the old `snapshots/status.json` intact.

Local Discovery TXT files are parsed from `../solutions/discovery/`. Register official submissions in `../solutions/discovery/manifest.json` with their submission ID. Unregistered TXT files remain available as `local-unregistered`; comments are never treated as evidence of online acceptance. `runs/` is not read.

Generated files are stable, compact JSON collections:

- `dataset-meta.json`: schema, manifest/source hashes, limits, and snapshot time;
- `presentations.json`: 10,115 shared initial presentations;
- `challenges.json`: 20,230 AC/Stable challenge records and status;
- `training.json`: 424 replay-verified AC training certificates;
- `solutions.json`: local certificates, verifier result, and provenance;
- `move-specs.json`: frozen move metadata needed by the app.

## Formatting

Prettier formats TypeScript, TSX, JSON, CSS, HTML, and Markdown. `pnpm format` formats the project and `pnpm format:check` checks it. `simple-git-hooks` installs a pre-commit hook; `lint-staged` formats only staged matching files before each commit.

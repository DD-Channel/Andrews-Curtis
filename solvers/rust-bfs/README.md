# Native exact bidirectional BFS

This Rust solver implements the frozen `ac-r2-v1` 14-move table and exact,
ordered presentation states. It expands BFS layers from the initial and target
states, chooses the smaller live frontier, compares full states on every
fingerprint hit, and reconstructs an official move sequence. Because both
search balls contain complete preceding layers, their first intersection is a
shortest path and the search returns immediately.

Build and run from the repository root:

```sh
cargo build --release --manifest-path solvers/rust-bfs/Cargo.toml
solvers/rust-bfs/target/release/acc-bfs \
  --manifest competition/tools/verifier/data/manifest.json \
  --id ac-01411 --max-depth 11 --max-expanded 10000000 \
  --max-total-length 10000 --time-limit 60 \
  --output runs/submissions/native-bfs.txt
PYTHONPATH=competition/tools python3 -m verifier \
  --manifest competition/tools/verifier/data/manifest.json \
  --submission runs/submissions/native-bfs.txt --pretty
```

Check every native move against the frozen official Python implementation on
deterministic random freely reduced states:

```sh
python3 solvers/rust-bfs/scripts/differential.py \
  --binary solvers/rust-bfs/target/release/apply-vectors --states 1000
python3 solvers/rust-bfs/scripts/differential_hybrid.py \
  --binary solvers/rust-bfs/target/release/hybrid-vectors --states 10000
```

`DepthExhausted` establishes that no path exists through the configured depth
only when the run did not report `LengthBound`, `NodeBudget`, or `TimeBudget`.
Native output is never trusted directly; replay it with the official Python
verifier before use.

## Certificate shortening

Existing AC TXT certificates can be shortened without changing their exact
ordered endpoints. The batch tool first cancels adjacent inverse moves, checks
every prefix against a complete exact target table, and then applies the listed
local bidirectional-BFS window passes in order:

```sh
solvers/rust-bfs/target/release/shorten-certificates \
  --manifest competition/tools/verifier/data/manifest.json \
  --input solutions/discovery/input.txt \
  --target-table runs/target-tables/target-d7-complete.bin.zst \
  --windows 6,7 --output runs/submissions/input-shortened.txt
```

Each target-table replacement has an exact shortest suffix, but neither the
retained prefix nor the complete shortened certificate is thereby proven
globally shortest. Always replay the resulting TXT with the official Python
verifier.

## Hybrid coverage search

`hybrid-beam` performs certificate-producing cyclic substitutions. Every
supermove is immediately expanded into `ac-r2-v1` moves and checked against
its cheaply computed successor. Quotient canonicalization is used only for
deduplication; beam nodes retain an ordered, actually reachable presentation
and its complete atomic path. The target-side exact ball is built once per
stage and shared by its deterministic restarts.

```sh
solvers/rust-bfs/target/release/acc-bfs \
  --manifest competition/tools/verifier/data/manifest.json \
  --algorithm hybrid-beam --preset coverage-100 \
  --id ac-00001 --id ac-00002 \
  --jobs 8 \
  --checkpoint-dir runs/hybrid-checkpoints \
  --jsonl runs/hybrid-coverage.jsonl \
  --emit-sac --output runs/submissions/hybrid-coverage.txt
```

The `coverage-100` preset runs the fixed quick, standard, and deep budgets in
that order and stops each challenge at its first solution. For smaller tests
omit the preset and use `--beam-width`, `--macro-depth`,
`--max-word-length`, `--restarts`, `--seed`, `--target-ball-depth`, and
`--target-ball-max-word-length`. The latter accepts `auto` (the default) or an
explicit numeric bound and is independent of the forward beam limit.
`--shorten-window` accepts 6 through 12 (values are clamped to that range).

Use `--mode find-any` to let hybrid beam finish as soon as both ordered
relators can be reduced independently to `x` and `y` using only inversion and
conjugation moves. This produces an official atomic suffix and does not claim
that the complete AC path is globally shortest. In this mode no target ball is
built by default; explicitly pass `--target-ball-depth N` to enable both U0
independent-suffix and exact target-ball closure. With `coverage-100`, an
explicit depth overrides every stage. `find-any` is not supported by
`exact-bfs`. See [the full requirements](docs/FIND_ANY_MODE.md).

Target balls use a shortest-path DAG with 2-bit packed, interned words, one
parent edge per state, and a 14-bit mask of every optimal next move. By default,
the builder derives a conservative length bound from the target depth and the
atomic move semantics, so no state within that depth is pruned. Persist and
reuse them across runs with `--target-ball-cache DIR`; complete files are named
`target-dN-complete.bin.zst`, while explicitly bounded files use
`target-dN-wM.bin.zst`. They are configuration- and structure-checked when
loaded. A
table can also be built or inspected independently:

Target mode uses depth 7 by default in custom and all `coverage-100` stages.
Pass `--target-ball-depth N` to override it. Find-any mode remains O(1) on the
target side unless that option is supplied explicitly.

```sh
solvers/rust-bfs/target/release/target-table build \
  --depth 7 --max-word-length auto \
  --output runs/target-tables/target-d7-complete.bin.zst
solvers/rust-bfs/target/release/target-table inspect \
  --input runs/target-tables/target-d7-complete.bin.zst
```

See [the compression design](docs/TARGET_BALL_COMPRESSION.md) for evidence
levels and the deliberately deferred symmetry/transporter layers.

`--jobs N` searches independent challenges concurrently (default `1`). Target
balls are built once per distinct stage configuration and shared read-only by
all workers. Certificates, JSONL rows, and diagnostics are buffered per
challenge and emitted by the main thread in input order, so output remains
ordered across worker counts. Seeded search tie-breaking is stable across
worker counts under node/depth budgets; elapsed times and the exact stopping
layer can differ when a wall-clock limit is active. Each concurrent challenge
still owns its beam and visited map, so choose `N` according to the stage's
measured peak memory.

A checkpoint is written after every completed macro layer as versioned
bincode inside zstd. `--resume` requires `--checkpoint-dir` and rejects any
manifest hash, challenge ID, seed, or search-configuration mismatch. Each
stage/restart has a separate checkpoint name. Checkpoints are recovery state,
not certificates.

Successful paths are internally replayed before they enter the submission
TXT. JSONL contains per-run stage, seed, depth, search counts, peak length,
termination reason, and elapsed time. `--emit-sac` adds the corresponding SAC
record with suffix `[16,15]`. Always run the generated TXT through the official
Python verifier; this executable never calls the SAIR API.

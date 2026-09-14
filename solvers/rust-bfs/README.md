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
```

`DepthExhausted` establishes that no path exists through the configured depth
only when the run did not report `LengthBound`, `NodeBudget`, or `TimeBudget`.
Native output is never trusted directly; replay it with the official Python
verifier before use.

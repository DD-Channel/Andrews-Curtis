# ACC search solvers

Experimental search code for the Discovery Track.  The code under
`competition/tools/verifier/` remains the authoritative implementation of move
semantics; solvers call it through a small adapter and verify every emitted
path before writing it.

The literature survey and engineering comparison of BFS, substitution search,
RL-guided beam search, learned portals, and ATP methods is maintained in
[`SEARCH_METHODS.md`](SEARCH_METHODS.md).

The theorem-covered corpus categories, their evidence boundary, and the
category-aware certificate solver are documented in
[`AC_TRIVIAL_CATEGORIES.md`](AC_TRIVIAL_CATEGORIES.md).

## Python quick-coverage solver

Run from the repository root:

```sh
PYTHONPATH=competition/tools:solvers/python/src python3 -m acc_search \
  --manifest competition/examples/training_manifest.json \
  --id ms-train-0160 \
  --output /tmp/acc-solutions.txt
```

The default algorithm is bounded greedy best-first search.  States with lower
total relator length are expanded first, followed by lower maximum relator
length and shorter path depth.  This is intended to find many easy instances
quickly; exhausting its node or depth budget is not evidence of
non-trivializability.

For Stable AC challenges the default fast path searches only the rank-2 AC
moves until `(x, y)` is reached, then appends moves `[16, 15]` to reach the
empty presentation.  Use `--direct-stable` to search all applicable Stable AC
moves directly; this has a much larger branching factor.

Useful batch options:

```sh
PYTHONPATH=competition/tools:solvers/python/src python3 -m acc_search \
  --manifest competition/tools/verifier/data/manifest.json \
  --prefix ac- --limit 100 \
  --max-expanded 50000 --max-depth 80 \
  --output runs/submissions/quick-ac.txt
```

Progress and aggregate statistics go to stderr.  Only paths rechecked by the
official verifier are written to the output file.

### Layered shortest-path BFS

For exact-state search in increasing official-move depth, select the layered
BFS backend:

```sh
PYTHONPATH=competition/tools:solvers/python/src python3 -m acc_search \
  --manifest competition/tools/verifier/data/manifest.json \
  --id ac-08491 --algorithm layered-bfs --max-depth 8 \
  --max-expanded 5000000 --max-total-length 10000 \
  --output runs/submissions/ac-08491-bfs.txt
```

The visited key is the exact ordered, freely reduced presentation: relator
order, inversion, cyclic rotation and generator symmetries are not treated as
free. `depth_exhausted` means every reachable exact state through
`--max-depth` was covered without length pruning. `node_budget`, `time_budget`
and `length_bound` are incomplete outcomes and do not establish minimality.

For larger shallow searches, `--algorithm bidirectional-bfs` grows exact BFS
layers from both the initial and target presentations. It expands the smaller
live frontier, completes a whole layer before accepting an intersection, and
uses the official inverse-move table to reconstruct the target-side half. The
depth limit applies to the combined path, not separately to both sides.

### Miller--Schupp substitution search

The specialized solver recognizes challenges against the public MS-1190
metadata, searches with cyclic substitution supermoves, and expands every
supermove into official `ac-r2-v1` move IDs before accepting a path:

```sh
PYTHONPATH=competition/tools:solvers/python/src python3 -m acc_search \
  --manifest competition/tools/verifier/data/manifest.json \
  --algorithm ms-substitution --ms-status open --prefix ac- --limit 20 \
  --max-expanded 10000 --max-total-length 40 \
  --output runs/submissions/ms-open.txt
```

Canonical states are used only as visited keys.  Search nodes retain an ordered,
actually reachable presentation, and every emitted path is replayed by the
official verifier.  The method follows the GS-Sub idea from *The Two-Hump
Problem* and the MIT-licensed
[AC-SolverX](https://github.com/Math-AI-Caltech/ACSolverX) reference
implementation, but uses a separate certificate-producing transition
implementation for this challenge's atomic move table.  `--ms-status open`
means the status frozen in the public MS-1190 metadata; it is not a live SAIR
progress query.  The specialized search currently supports AC challenges only.
Use `--algorithm substitution` to run the same certificate-producing
supermove search on arbitrary AC challenges without MS metadata filtering.

An optional Numba candidate/canonicalization backend is available for larger
node budgets. Install the extra dependencies in an isolated environment and
select it explicitly:

```sh
python3 -m pip install -e 'solvers/python[fast]'
PYTHONPATH=competition/tools:solvers/python/src python3 -m acc_search \
  --manifest competition/tools/verifier/data/manifest.json \
  --algorithm ms-substitution-fast --id ac-00413 \
  --max-expanded 10000 --max-total-length 40 \
  --output runs/submissions/ms-fast.txt
```

The fast backend is not the default. On the current 10,000-node hard-MS
benchmark it preserves all 553,767 visited states and improves wall time only
modestly (24.21 s to 23.10 s), while increasing peak RSS (663 MB to 869 MB).
Easy training instances remain faster in the dependency-free backend. This
backend is therefore an experimental seam for deeper native optimization, not
a general performance claim.

## Tests

The native exact bidirectional BFS for larger shallow searches is documented
in [`rust-bfs/README.md`](rust-bfs/README.md). Its output must still be replayed
by the official Python verifier.

```sh
PYTHONPATH=competition/tools:solvers/python/src python3 -m pytest solvers/python/tests
```

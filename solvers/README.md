# ACC search solvers

Experimental search code for the Discovery Track.  The code under
`competition/tools/verifier/` remains the authoritative implementation of move
semantics; solvers call it through a small adapter and verify every emitted
path before writing it.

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

## Tests

```sh
PYTHONPATH=competition/tools:solvers/python/src python3 -m pytest solvers/python/tests
```

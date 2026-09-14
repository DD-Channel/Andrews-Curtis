# AC-Solver isolated integration

The upstream MIT-licensed project is pinned at commit
`fd65d8f6464eb6ebc4d4814051b36eafdf4028ad` in
`solvers/external/AC-Solver`. No upstream file is modified. Generated output
belongs under the ignored `runs/ac-solver/` directory.

Only the upstream NumPy classical greedy implementation is loaded. Its
package initializer also imports the optional RL stack, so the adapter loads
the required source modules directly; this avoids installing PyTorch,
Gymnasium and W&B for classical-search experiments.

AC-Solver uses 12 actions and accepts eight signed/ordered one-letter terminal
states. `adapter.py` maps those actions to `ac-r2-v1`, appends a short terminal
normalization to the exact ordered `(x,y)` target, and the runner verifies every
emitted certificate with the official verifier.

Create an isolated minimal environment:

```sh
uv venv --python 3.11 .venvs/ac-solver
uv pip install --python .venvs/ac-solver/bin/python numpy==1.24.3
```

Reproduce a bounded greedy run on already-solved cases with short public best
lengths:

```sh
PYTHONPATH=competition/tools .venvs/ac-solver/bin/python \
  solvers/integrations/ac_solver/run.py \
  --manifest competition/tools/verifier/data/manifest.json \
  --known-lengths runs/ac-progress-latest.json \
  --max-known-length 14 --limit 10 --max-nodes 100000 \
  --output runs/ac-solver/short-known.txt \
  --report runs/ac-solver/short-known.json
```

These solved cases test compatibility and relative search difficulty; finding
them is not a new competition discovery. Use repeated `--id ac-NNNNN` options
for a bounded run on selected unsolved cases.

The upstream BFS is intentionally not exposed: its current expansion loop
recomputes relator lengths from the initial presentation instead of the popped
state. A diagnostic five-case run at 100,000 states solved none, but that result
is not a valid comparison until the upstream implementation is corrected.

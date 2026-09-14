# ACSolverX isolated exploration

Upstream is pinned as the Git submodule `solvers/external/ACSolverX`.  No file
inside that submodule is modified.  Local dependencies live in the ignored
`.venvs/acsolverx` virtual environment and generated results live under the
ignored `runs/acsolverx` (plus beam CSVs under `runs/`).

## Reproduction environment

- Upstream commit: `6a12515fe1d95178a483b76d5553266e61122417`
- Python: 3.12.7
- GPU: NVIDIA GeForce RTX 4060 Laptop GPU, 8 GB
- JAX: 0.6.0, CUDA device detected
- NumPy / Numba: 2.1.3 / 0.63.1

```sh
uv venv --python 3.12 .venvs/acsolverx
uv pip install --python .venvs/acsolverx/bin/python \
  -r solvers/external/ACSolverX/requirements-cuda.txt
```

## Dataset overlap

Canonical comparison uses the same relator-order, cyclic-rotation and
relator-inversion quotient as the ACC MS recognizer.

| ACSolverX data | Rows | Canonical unique | Official overlap | Overlap details |
|---|---:|---:|---:|---|
| `1190MS.txt` | 1,190 | 1,190 | 733 | all scored MS: open 550, uncertified 183 |
| `AC19.txt` | 140,535 | 140,535 | 97 | AK 3, MS-uncertified 40, other 54 |
| `AC19_extended.txt` | 156,762 | 156,753 | 249 | AK 3, MS-uncertified 179, other 67 |
| `AC1M.txt.gz` | 1,136,154 | 943,083 | 254 | AK 2, MS-uncertified 12, other 240 |

None of AC-19, AC19-extended, or AC-1M overlaps a scored freeze-open MS.
Thus these training sets do not contain a direct solution-data leak for the
550 open MS instances.  `1190MS.txt` contains their initial states, not paths.

Reproduce with `audit.py`; the detailed result, including challenge IDs, is
written to `runs/acsolverx/overlap.json`.

## Checkpoint findings

The upstream path validator does not run against the current checkout as-is:
the current `AC19_extended.txt` has 156,762 rows, while checkpoint
`solve_data` has shape `(157217, 96)`.  Orbax refuses this mismatch.  The model
parameters themselves restore successfully (95 leaves, 137,765 parameters).

An isolated compatibility dataset with 455 appended padding rows allowed the
saved arrays to be inspected without changing upstream.  At step 1000:

- all stored rows flagged solved: 146,543 / 157,217;
- first 634 rows flagged solved: 607 / 634, not 610 at this individual step;
- stored macro-path width: 96.

The `first_1190_rows` statistic must not be interpreted as MS-1190 coverage:
only the first 634 rows of `AC19_extended.txt` are the MS prefix; subsequent
rows are AC-19 data.  The upstream beam script's `training-solved` annotation
is likewise meaningless when evaluating a different dataset by coincident
numeric indices.

`checkpoint_audit.py` records these facts without changing the checkpoint.

## Search smoke tests

The exporter sorted the 550 scored open MS presentations by total length and
converted them to ACSolverX's two padded 24-letter blocks.

| Run | Result | Wall time |
|---|---:|---:|
| first instance, beam 64, 30 macro steps | 0 / 1 | 4.7 s including JIT |
| first 20, beam 1,024, 150 macro steps | 0 / 20 | 115.3 s |

These are bounded negative search results, not evidence of non-triviality.
They show that the released policy does not immediately add coverage over the
known GS-Sub-hard open set at a moderate beam budget.

The standalone Numba greedy notebook also runs unchanged in the isolated
environment.  Its worked `MS(3, YXyxy)` example visits six nodes in 0.7643 s
(including compilation) and reaches the known `AK(3)` representative after
three substitutions.  The notebook reports this as finding a
"counterexample" target; it is a reduction to a recognized hard
representative, not a trivialization certificate.

## Current conclusion

The useful next step is the upstream Numba state/canonicalization machinery,
benchmarked behind our official certificate-producing transition layer.
The released PPO checkpoint is operational on this GPU, but its current data
shape inconsistency and 0/20 open-MS smoke result make a larger checkpoint
campaign lower priority than a fast GS-Sub backend and differential tests.

That backend is now implemented as the optional `ms-substitution-fast`
algorithm without changing this submodule. Differential tests cover reachable
and deterministic random states, and certificate construction remains in the
reference layer. Results on `ac-00413`, 10,000 expanded nodes:

| Backend | Visited | Wall time | Peak RSS |
|---|---:|---:|---:|
| reference Python | 553,767 | 24.21 s | 663 MB |
| Numba candidates + canonicalization | 553,767 | 23.10 s | 869 MB |

The 4.6% wall-time gain is real but too small to justify making it the default;
Python/NumPy conversion and Python-owned frontier/state storage now dominate.
A substantial next speedup requires a fully native search loop or batched
fixed-width state store, not more isolated helper compilation.

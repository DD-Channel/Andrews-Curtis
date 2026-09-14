#!/usr/bin/env python3
"""Compare Rust canonical keys and substitution witnesses with Python."""
import argparse, json, random, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / "competition" / "tools"), str(ROOT / "solvers" / "python" / "src")]
from acc_search.ms import canonical_state  # noqa: E402
from acc_search.substitution import substitution_successors  # noqa: E402
from verifier import core  # noqa: E402

def main():
    p = argparse.ArgumentParser(); p.add_argument("--binary", type=Path, required=True)
    p.add_argument("--states", type=int, default=100); p.add_argument("--seed", type=int, default=20260914)
    args = p.parse_args(); rng = random.Random(args.seed); states = [((1,), (2,))]
    for _ in range(args.states - 1):
        state = rng.choice(states)
        for _ in range(rng.randrange(1, 5)):
            candidate = core.apply_move(state, rng.randrange(core.NUM_MOVES))
            if max(map(len, candidate)) <= 12: state = candidate
        states.append(state)
    rows = "\n".join(json.dumps({"state": s}) for s in states) + "\n"
    got = subprocess.run([str(args.binary)], input=rows, text=True, capture_output=True, check=True).stdout.splitlines()
    for i, (state, line) in enumerate(zip(states, got)):
        row = json.loads(line); assert tuple(map(tuple, row["canonical"])) == canonical_state(state), i
        expected = list(substitution_successors(state)); actual = [(tuple(map(tuple, s)), tuple(path)) for s, path in row["successors"]]
        assert actual == expected, f"substitution candidates differ at state {i}"
        for successor, path in actual:
            replayed = state
            for move in path: replayed = core.apply_move(replayed, move)
            assert replayed == successor, i
    print(f"ok: {len(states)} reachable states: canonical keys, successors, and atomic witnesses")

if __name__ == "__main__": main()

#!/usr/bin/env python3
"""Compare Rust canonical keys and substitution witnesses with Python."""
import argparse, json, random, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / "competition" / "tools"), str(ROOT / "solvers" / "python" / "src")]
from acc_search.ms import canonical_state  # noqa: E402
from acc_search.substitution import substitution_successors  # noqa: E402
from verifier import core  # noqa: E402

CONJUGATION_MOVE = {
    (0, 1): 6, (0, -1): 7, (0, 2): 8, (0, -2): 9,
    (1, 1): 10, (1, -1): 11, (1, 2): 12, (1, -2): 13,
}

def independent_suffix(state):
    words = [list(state[0]), list(state[1])]
    suffix = []
    for relator in range(2):
        word = words[relator]
        while len(word) >= 2 and word[0] == -word[-1]:
            suffix.append(CONJUGATION_MOVE[relator, -word[0]])
            word = word[1:-1]
        words[relator] = word
    cores = tuple(map(tuple, words))
    if cores not in {((1,), (2,)), ((-1,), (2,)), ((1,), (-2,)), ((-1,), (-2,))}:
        return None
    if words[0] == [-1]: suffix.append(0)
    if words[1] == [-2]: suffix.append(1)
    return suffix

def main():
    p = argparse.ArgumentParser(); p.add_argument("--binary", type=Path, required=True)
    p.add_argument("--states", type=int, default=100); p.add_argument("--seed", type=int, default=20260914)
    args = p.parse_args(); rng = random.Random(args.seed); states = [((1,), (2,))]
    for index in range(args.states - 1):
        if index % 2 == 0:
            state = ((1,), (2,))
            if rng.randrange(2): state = core.apply_move(state, 0)
            if rng.randrange(2): state = core.apply_move(state, 1)
            for _ in range(rng.randrange(9)):
                state = core.apply_move(state, rng.choice((6, 7, 8, 9, 10, 11, 12, 13)))
        else:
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
        expected_suffix = independent_suffix(state)
        assert row["independent_suffix"] == expected_suffix, f"independent suffix differs at state {i}: {state}"
        if expected_suffix is None:
            assert row["independent_terminal"] is None, i
        else:
            terminal = state
            for move in expected_suffix: terminal = core.apply_move(terminal, move)
            assert tuple(map(tuple, row["independent_terminal"])) == terminal == ((1,), (2,)), i
    print(f"ok: {len(states)} states: canonical keys, successors, atomic witnesses, and U0 oracle")

if __name__ == "__main__": main()

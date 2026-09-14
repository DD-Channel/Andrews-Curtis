#!/usr/bin/env python3
"""Compare native move transitions with the frozen official verifier."""

import argparse
import json
import random
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "competition" / "tools"))

from verifier import core  # noqa: E402


def reduced_word(rng, max_length):
    word = []
    for _ in range(rng.randrange(max_length + 1)):
        choices = [letter for letter in (1, -1, 2, -2)
                   if not word or letter != -word[-1]]
        word.append(rng.choice(choices))
    return tuple(word)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", type=Path, required=True)
    parser.add_argument("--states", type=int, default=1000)
    parser.add_argument("--max-word-length", type=int, default=24)
    parser.add_argument("--seed", type=int, default=20260914)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    vectors = []
    expected = []
    for _ in range(args.states):
        state = (reduced_word(rng, args.max_word_length),
                 reduced_word(rng, args.max_word_length))
        for movement in range(core.NUM_MOVES):
            vectors.append(json.dumps({"state": state, "movement": movement}))
            expected.append(core.apply_move(state, movement))

    completed = subprocess.run(
        [str(args.binary)], input="\n".join(vectors) + "\n",
        text=True, capture_output=True, check=True)
    lines = completed.stdout.splitlines()
    if len(lines) != len(expected):
        raise AssertionError(f"expected {len(expected)} rows, got {len(lines)}")
    for index, (line, wanted) in enumerate(zip(lines, expected)):
        got = tuple(tuple(word) for word in json.loads(line)["state"])
        if got != wanted:
            raise AssertionError(
                f"transition {index} differs: got={got}, expected={wanted}")
    print(f"ok: {args.states} states x {core.NUM_MOVES} moves "
          f"= {len(expected)} exact transitions")


if __name__ == "__main__":
    main()

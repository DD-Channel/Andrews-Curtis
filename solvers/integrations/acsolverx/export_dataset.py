"""Export selected SAIR presentations in ACSolverX's padded text format."""

import argparse
import csv
import json
from pathlib import Path


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--classifications", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--family")
    parser.add_argument("--ms-status")
    parser.add_argument("--max-length", type=int, default=24,
                        help="maximum length of each relator")
    args = parser.parse_args(argv)

    with open(args.classifications, newline="", encoding="utf-8") as source:
        rows = list(csv.DictReader(source))
    selected = {
        row["challenge_id"] for row in rows
        if (not args.family or row["family"] == args.family)
        and (not args.ms_status
             or row["ms_status_at_freeze"] == args.ms_status)
    }
    with open(args.manifest, encoding="utf-8") as source:
        manifest = json.load(source)
    challenges = [row for row in manifest["challenges"]
                  if row["challenge_id"] in selected]
    challenges.sort(key=lambda row: (sum(map(len, row["initial_relators"])),
                                     row["challenge_id"]))
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8") as target:
        for challenge in challenges:
            blocks = []
            for word in challenge["initial_relators"]:
                if len(word) > args.max_length:
                    raise ValueError(
                        f"{challenge['challenge_id']} exceeds max relator length")
                blocks.extend(word + [0] * (args.max_length - len(word)))
            target.write(repr(blocks) + "\n")
    print(f"exported {len(challenges)} presentations to {output}")


if __name__ == "__main__":
    main()

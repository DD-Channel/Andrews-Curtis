"""Export selected SAIR presentations in ACSolverX's padded text format."""

import argparse
from collections import Counter
import csv
import json
import os
from pathlib import Path
import tempfile


def _atomic_write(path, lines):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
                "w", encoding="utf-8", newline="\n", dir=path.parent,
                prefix=path.name + ".", suffix=".tmp", delete=False) as target:
            temporary = Path(target.name)
            target.writelines(lines)
        os.replace(temporary, path)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--classifications", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--family")
    parser.add_argument("--ms-status")
    parser.add_argument("--ids-file",
                        help="optional newline-separated AC challenge IDs")
    parser.add_argument("--ids-output",
                        help="write exported challenge IDs in dataset order")
    parser.add_argument("--max-length", type=int, default=24,
                        help="maximum length of each relator")
    args = parser.parse_args(argv)

    with open(args.classifications, newline="", encoding="utf-8") as source:
        rows = list(csv.DictReader(source))
    known_ids = {row["challenge_id"] for row in rows}
    selected = {
        row["challenge_id"] for row in rows
        if (not args.family or row["family"] == args.family)
        and (not args.ms_status
             or row["ms_status_at_freeze"] == args.ms_status)
    }
    if args.ids_file:
        with open(args.ids_file, encoding="utf-8") as source:
            requested_rows = [line.strip() for line in source if line.strip()]
        requested = set(requested_rows)
        duplicates = sorted(cid for cid, count in Counter(requested_rows).items()
                            if count > 1)
        unknown = sorted(requested - known_ids)
        filtered = sorted((requested & known_ids) - selected)
        problems = []
        if duplicates:
            problems.append("duplicate IDs: %s" % ", ".join(duplicates))
        if unknown:
            problems.append("unknown IDs: %s" % ", ".join(unknown))
        if filtered:
            problems.append("IDs excluded by filters: %s"
                            % ", ".join(filtered))
        if problems:
            raise ValueError("; ".join(problems))
        selected &= requested
    with open(args.manifest, encoding="utf-8") as source:
        manifest = json.load(source)
    challenges = [row for row in manifest["challenges"]
                  if row["challenge_id"] in selected]
    missing_manifest = sorted(selected - {row["challenge_id"]
                                          for row in challenges})
    if missing_manifest:
        raise ValueError("IDs absent from manifest: %s"
                         % ", ".join(missing_manifest))
    challenges.sort(key=lambda row: (sum(map(len, row["initial_relators"])),
                                     row["challenge_id"]))
    for challenge in challenges:
        for word in challenge["initial_relators"]:
            if len(word) > args.max_length:
                raise ValueError(
                    f"{challenge['challenge_id']} exceeds max relator length")

    data_lines = []
    for challenge in challenges:
        blocks = []
        for word in challenge["initial_relators"]:
            blocks.extend(word + [0] * (args.max_length - len(word)))
        data_lines.append(repr(blocks) + "\n")
    output = Path(args.output)
    _atomic_write(output, data_lines)
    if args.ids_output:
        ids_output = Path(args.ids_output)
        _atomic_write(ids_output,
                      (row["challenge_id"] + "\n" for row in challenges))
    print(f"exported {len(challenges)} presentations to {output}")


if __name__ == "__main__":
    main()

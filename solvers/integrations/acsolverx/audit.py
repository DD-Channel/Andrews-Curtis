"""Audit ACSolverX datasets against the frozen SAIR ACC manifest.

This adapter deliberately lives outside the upstream Git submodule.
"""

import argparse
import ast
import csv
import gzip
import json
from collections import Counter
from pathlib import Path

from acc_search.ms import canonical_state


def decode_flat(row):
    if len(row) % 2:
        raise ValueError("presentation has odd padded length")
    half = len(row) // 2
    words = []
    for block in (row[:half], row[half:]):
        first_zero = next((i for i, letter in enumerate(block)
                           if letter == 0), len(block))
        if any(letter != 0 for letter in block[first_zero:]):
            raise ValueError("internal zero padding")
        words.append(tuple(block[:first_zero]))
    return tuple(words)


def dataset_keys(path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as source:
        for line_number, line in enumerate(source, 1):
            if not line.strip():
                continue
            try:
                yield canonical_state(decode_flat(ast.literal_eval(line)))
            except (SyntaxError, ValueError, TypeError) as exc:
                raise ValueError(f"{path}:{line_number}: {exc}") from exc


def load_official(manifest_path, classifications_path):
    with open(manifest_path, encoding="utf-8") as source:
        manifest = json.load(source)
    ac = [row for row in manifest["challenges"]
          if row["challenge_id"].startswith("ac-")]
    by_key = {
        canonical_state(tuple(tuple(word) for word in row["initial_relators"])):
        row["challenge_id"] for row in ac
    }
    with open(classifications_path, newline="", encoding="utf-8") as source:
        labels = {row["challenge_id"]: row for row in csv.DictReader(source)}
    return manifest, by_key, labels


def audit_dataset(path, official, labels):
    keys = list(dataset_keys(path))
    unique = set(keys)
    matched_ids = {official[key] for key in unique & official.keys()}
    families = Counter(labels[cid]["family"] for cid in matched_ids)
    ms_statuses = Counter(
        labels[cid]["ms_status_at_freeze"] for cid in matched_ids
        if labels[cid]["family"] == "miller-schupp")
    return {
        "path": str(path),
        "rows": len(keys),
        "unique_canonical_presentations": len(unique),
        "duplicate_rows": len(keys) - len(unique),
        "official_overlap": len(matched_ids),
        "official_family_counts": dict(sorted(families.items())),
        "official_ms_status_counts": dict(sorted(ms_statuses.items())),
        "official_challenge_ids": sorted(matched_ids),
    }


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--classifications", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("datasets", nargs="+")
    args = parser.parse_args(argv)
    manifest, official, labels = load_official(
        args.manifest, args.classifications)
    result = {
        "manifest_hash": manifest["manifest_hash"],
        "official_presentations": len(official),
        "datasets": [audit_dataset(Path(path), official, labels)
                     for path in args.datasets],
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8") as target:
        json.dump(result, target, indent=2, sort_keys=True)
        target.write("\n")


if __name__ == "__main__":
    main()

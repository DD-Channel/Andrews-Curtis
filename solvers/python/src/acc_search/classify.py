"""Reproducible structural classification of the public ACC instances."""

import argparse
import csv
import json
from collections import Counter
from pathlib import Path

from verifier import core

from .ms import canonical_state, identify, load_index


FAMILY_MS = "miller-schupp"
FAMILY_AK = "akbulut-kirby"
FAMILY_UNKNOWN = "unclassified"


def _signed_generator_image(word, swap, x_sign, y_sign):
    result = []
    for letter in word:
        generator = abs(letter)
        sign = 1 if letter > 0 else -1
        if swap:
            generator = 3 - generator
        image_sign = x_sign if generator == 1 else y_sign
        result.append(sign * image_sign * generator)
    return tuple(result)


def ak_presentation(n):
    """Return AK(n) relators x^n y^-(n+1), xyxy^-1x^-1y^-1."""
    if n < 2:
        raise ValueError("AK parameter n must be at least 2")
    return ((1,) * n + (-2,) * (n + 1),
            (1, 2, 1, -2, -1, -2))


def load_ak_index(max_total_length=40):
    """Index AK instances up to a length bound under signed permutations."""
    index = {}
    # |AK(n)| = 2n + 7 before cyclic reduction.
    for n in range(2, max(2, (max_total_length - 7) // 2) + 1):
        state = ak_presentation(n)
        for swap in (False, True):
            for x_sign in (-1, 1):
                for y_sign in (-1, 1):
                    transformed = tuple(
                        _signed_generator_image(word, swap, x_sign, y_sign)
                        for word in state)
                    key = canonical_state(transformed)
                    previous = index.setdefault(key, n)
                    if previous != n:
                        raise ValueError("ambiguous AK canonical state")
    return index


def _cyclic_total_length(relators):
    from .ms import cyclic_reduce
    return sum(len(cyclic_reduce(tuple(word))) for word in relators)


def classify_challenge(challenge, ms_index, ak_index):
    """Classify one challenge, preferring the official MS denominator."""
    relators = challenge["initial_relators"]
    total_length = sum(map(len, relators))
    row = {
        "challenge_id": challenge["challenge_id"],
        "total_length": total_length,
        "cyclic_total_length": _cyclic_total_length(relators),
        "relator_lengths": "%d %d" % tuple(map(len, relators)),
        "family": FAMILY_UNKNOWN,
        "family_parameter": "",
        "recognition": "",
        "ms_status_at_freeze": "",
        "ms_sequence": "",
        "ms_reported_class": "",
    }
    instance = identify(challenge, ms_index)
    if instance is not None:
        row.update({
            "family": FAMILY_MS,
            "family_parameter": "n=%d" % instance.n,
            "recognition": "published-ms1190-reconstruction",
            "ms_status_at_freeze": instance.status_at_freeze,
            "ms_sequence": instance.sequence,
            "ms_reported_class": instance.reported_class,
        })
        return row
    key = canonical_state(tuple(tuple(word) for word in relators))
    n = ak_index.get(key)
    if n is not None:
        row.update({
            "family": FAMILY_AK,
            "family_parameter": "n=%d" % n,
            "recognition": "signed-generator-permutation+relator-dihedral",
        })
    return row


def classify_manifest(manifest, ms_index, ak_index):
    """Classify each distinct presentation once, using its AC challenge ID."""
    challenges = [challenge for challenge in manifest["challenges"]
                  if challenge["challenge_id"].startswith("ac-")]
    if len(challenges) != manifest["presentation_count"]:
        raise ValueError("manifest AC rows do not equal presentation_count")
    return [classify_challenge(challenge, ms_index, ak_index)
            for challenge in challenges]


def summarize(rows, manifest):
    family_counts = Counter(row["family"] for row in rows)
    length_counts = Counter(row["total_length"] for row in rows)
    ms_status_counts = Counter(
        row["ms_status_at_freeze"] for row in rows
        if row["family"] == FAMILY_MS)
    ak_n_counts = Counter(
        row["family_parameter"] for row in rows
        if row["family"] == FAMILY_AK)
    return {
        "manifest_hash": manifest["manifest_hash"],
        "presentation_count": len(rows),
        "challenge_count": manifest["challenge_count"],
        "family_counts": dict(sorted(family_counts.items())),
        "ms_status_counts": dict(sorted(ms_status_counts.items())),
        "ak_parameter_counts": dict(sorted(ak_n_counts.items())),
        "total_length_counts": {str(k): length_counts[k]
                                for k in sorted(length_counts)},
        "recognition_scope": {
            FAMILY_MS: "exact reconstruction of rows in public MS-1190 metadata, modulo relator order, cyclic rotation, and inversion",
            FAMILY_AK: "AK(n), n>=2 and total length<=40, modulo relator order, cyclic rotation/inversion, generator swap, and generator inversion",
            FAMILY_UNKNOWN: "no match by the implemented MS or AK recognizers; not a claim of a new family",
        },
    }


def build_parser():
    parser = argparse.ArgumentParser(
        prog="acc-classify", description="classify public ACC presentations")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--ms-metadata", required=True)
    parser.add_argument("--csv", required=True, dest="csv_path")
    parser.add_argument("--summary", required=True)
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    with open(args.manifest, encoding="utf-8") as source:
        manifest = json.load(source)
    ms_index = load_index(args.ms_metadata)
    rows = classify_manifest(manifest, ms_index, load_ak_index())

    csv_path = Path(args.csv_path)
    summary_path = Path(args.summary)
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    summary_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=rows[0].keys(),
                                lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    with summary_path.open("w", encoding="utf-8") as target:
        json.dump(summarize(rows, manifest), target, ensure_ascii=False,
                  indent=2, sort_keys=True)
        target.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

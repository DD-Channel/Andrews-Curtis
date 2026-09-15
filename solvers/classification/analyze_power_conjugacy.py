#!/usr/bin/env python3
"""Survey power-conjugacy relators in the public ACC presentation corpus.

The recognized oriented template is

    b^-(n+1) a^-1 b^n a,  n >= 1,

up to cyclic rotation and inversion of the relator.  The two orientations
``x_by_y`` (a=x,b=y) and ``y_by_x`` (a=y,b=x) are kept distinct.  A match is
a syntactic observation, not a claim about the construction provenance of an
instance.
"""

import argparse
import csv
import json
from collections import Counter
from pathlib import Path
from typing import NamedTuple


ORIENTATIONS = {
    "x_by_y": (1, 2),
    "y_by_x": (2, 1),
}


def inverse(word):
    return tuple(-letter for letter in reversed(word))


def rotations(word):
    word = tuple(word)
    return {word[index:] + word[:index] for index in range(len(word))}


def dihedral_words(word):
    """Return cyclic rotations of a relator and of its inverse."""
    return rotations(word) | rotations(inverse(word))


def free_reduce(word):
    result = []
    for letter in word:
        if result and result[-1] == -letter:
            result.pop()
        else:
            result.append(letter)
    return tuple(result)


def cyclic_reduce(word):
    word = free_reduce(word)
    while len(word) >= 2 and word[0] == -word[-1]:
        word = word[1:-1]
    return word


def canonical_word(word):
    word = cyclic_reduce(word)
    return min(dihedral_words(word)) if word else ()


def canonical_state(relators):
    return tuple(sorted((canonical_word(word) for word in relators), key=lambda w: (len(w), w)))


def template(a, b, n):
    if n < 1:
        raise ValueError("n must be at least 1")
    return (-b,) * (n + 1) + (-a,) + (b,) * n + (a,)


def match_relator(word):
    """Return all (orientation, n) template matches for one relator."""
    word = tuple(word)
    # Template length is 2n+3.
    if len(word) < 5 or (len(word) - 3) % 2:
        return []
    n = (len(word) - 3) // 2
    variants = dihedral_words(word)
    return [
        (name, n)
        for name, (a, b) in ORIENTATIONS.items()
        if template(a, b, n) in variants
    ]


def classify_matches(matches):
    present = [bool(item) for item in matches]
    if not any(present):
        return "none"
    if present == [True, False]:
        return "r0_only"
    if present == [False, True]:
        return "r1_only"
    orientations = [{name for name, _ in item} for item in matches]
    if any(left != right for left in orientations[0] for right in orientations[1]):
        return "both_xy_swapped"
    return "both_same_orientation"


def exponent_sum(word, generator):
    return sum(1 if letter == generator else -1 if letter == -generator else 0 for letter in word)


def is_miller_schupp_form(relators, matches):
    """Check the companion exponent condition for at least one BS relation.

    If relator i is ``a^-1 b^n a = b^(n+1)``, the other relator can be
    written as ``a = w`` with exponent sum zero on a exactly when its
    exponent sum on a is +/-1 (the sign depends on relator inversion).
    """
    for index, relator_matches in enumerate(matches):
        companion = relators[1 - index]
        for orientation, _ in relator_matches:
            stable_generator = ORIENTATIONS[orientation][0]
            if abs(exponent_sum(companion, stable_generator)) == 1:
                return True
    return False


class PublishedMS(NamedTuple):
    sequence: int
    n: int


def load_published_ms_index(path):
    """Reconstruct the public MS-1190 rows under documented equivalences."""
    index = {}
    with open(path, newline="", encoding="utf-8") as source:
        for row in csv.DictReader(source):
            n = int(row["n"])
            w = tuple(map(int, row["w_vector"].split()))
            relators = (
                (-1,) + (2,) * n + (1,) + (-2,) * (n + 1),
                free_reduce((1,) + inverse(w)),
            )
            key = canonical_state(relators)
            if key in index:
                raise ValueError("duplicate published Miller-Schupp presentation")
            index[key] = PublishedMS(sequence=int(row["seq"]), n=n)
    return index


def analyze_challenge(challenge, published_ms_index=None):
    relators = challenge["initial_relators"]
    matches = [match_relator(word) for word in relators]
    relation_category = classify_matches(matches)
    ms_form = is_miller_schupp_form(relators, matches)
    published = (published_ms_index or {}).get(canonical_state(relators))
    structural_family = (
        "paired-bs"
        if relation_category.startswith("both_")
        else "miller-schupp-form"
        if ms_form
        else "bs-relation-only"
        if relation_category != "none"
        else "none"
    )
    return {
        "challenge_id": challenge["challenge_id"],
        "structural_family": structural_family,
        "relation_category": relation_category,
        "published_ms": published is not None,
        "published_ms_sequence": published.sequence if published else "",
        "published_ms_n": published.n if published else "",
        "r0_length": len(relators[0]),
        "r1_length": len(relators[1]),
        "r0_matches": ";".join(f"{name}:n={n}" for name, n in matches[0]),
        "r1_matches": ";".join(f"{name}:n={n}" for name, n in matches[1]),
    }


def analyze_manifest(manifest, published_ms_index=None):
    """Analyze each distinct presentation once, represented by its AC row."""
    challenges = [
        challenge
        for challenge in manifest["challenges"]
        if challenge["challenge_id"].startswith("ac-")
    ]
    if len(challenges) != manifest["presentation_count"]:
        raise ValueError("AC rows do not match presentation_count")
    return [analyze_challenge(challenge, published_ms_index) for challenge in challenges]


def summarize(rows, manifest):
    categories = Counter(row["structural_family"] for row in rows)
    relation_categories = Counter(row["relation_category"] for row in rows)
    parameters = Counter()
    for row in rows:
        for field in ("r0_matches", "r1_matches"):
            for match in filter(None, row[field].split(";")):
                parameters[match] += 1
    examples = {}
    for category in sorted(categories):
        examples[category] = [
            row["challenge_id"] for row in rows if row["structural_family"] == category
        ][:10]
    return {
        "manifest_hash": manifest["manifest_hash"],
        "presentation_count": len(rows),
        "recognition": (
            "b^-(n+1) a^-1 b^n a for n>=1, modulo cyclic rotation and "
            "relator inversion; generator orientation retained"
        ),
        "category_counts": dict(sorted(categories.items())),
        "relation_category_counts": dict(sorted(relation_categories.items())),
        "published_ms_count": sum(row["published_ms"] for row in rows),
        "published_ms_by_structural_family": dict(
            sorted(
                Counter(
                    row["structural_family"] for row in rows if row["published_ms"]
                ).items()
            )
        ),
        "match_counts": dict(sorted(parameters.items())),
        "examples": examples,
    }


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--manifest",
        default="competition/tools/verifier/data/manifest.json",
        help="official verifier manifest (default: %(default)s)",
    )
    parser.add_argument(
        "--ms-metadata",
        default="competition/tools/verifier/data/ms1190_metadata.csv",
        help="public MS-1190 metadata (default: %(default)s)",
    )
    parser.add_argument("--csv", dest="csv_path", help="optional per-presentation CSV output")
    parser.add_argument("--summary", help="optional JSON summary output; stdout if omitted")
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    with open(args.manifest, encoding="utf-8") as source:
        manifest = json.load(source)
    rows = analyze_manifest(manifest, load_published_ms_index(args.ms_metadata))
    result = summarize(rows, manifest)
    if args.csv_path:
        path = Path(args.csv_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("w", newline="", encoding="utf-8") as target:
            writer = csv.DictWriter(target, fieldnames=rows[0].keys(), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
    rendered = json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    if args.summary:
        path = Path(args.summary)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

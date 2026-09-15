#!/usr/bin/env python3
"""Classify public ACC presentations by machine-recognizable literature families.

The output separates exact syntactic recognition from theorem status.  It does
not attempt to decide thickenability or infer an R-link origin from an arbitrary
Q**-equivalent presentation.
"""

import argparse
import csv
import json
from collections import Counter
from pathlib import Path

import analyze_power_conjugacy as power


def signed_images(relators):
    for swap in (False, True):
        for x_sign in (-1, 1):
            for y_sign in (-1, 1):
                transformed = []
                for word in relators:
                    image = []
                    for letter in word:
                        generator = 3 - abs(letter) if swap else abs(letter)
                        image_sign = x_sign if generator == 1 else y_sign
                        image.append((1 if letter > 0 else -1) * image_sign * generator)
                    transformed.append(tuple(image))
                yield tuple(transformed)


def symmetric_keys(relators):
    return {power.canonical_state(state) for state in signed_images(relators)}


def word_power(word, exponent):
    return tuple(word) * exponent if exponent >= 0 else power.inverse(word) * (-exponent)


def ms_presentation(n, w):
    return (
        (-1,) + (2,) * n + (1,) + (-2,) * (n + 1),
        power.free_reduce((1,) + power.inverse(w)),
    )


def ak_presentation(n):
    return (
        (1,) * n + (-2,) * (n + 1),
        (1, 2, 1, -2, -1, -2),
    )


def rlink_presentations(n):
    yx = (2, 1)
    xy = (1, 2)
    xyx = (1, 2, 1)
    yxx = (2, 1, 1)
    return {
        "r-link-p(3,2;4/(4n+1))": (
            (1,) + word_power(yx, n) + (2,) + word_power(yx, n) + (2,),
            (1,) + word_power(yx, n) + (2,) + word_power(xy, n),
        ),
        "r-link-p(3,2;4/(4n+3))": (
            (2,) + word_power(xyx, n) + word_power(yxx, n) + (2, 1),
            (1,) + word_power(yxx, n) + (2, 1, 2) + word_power(xyx, n) + (1, 2),
        ),
    }


def build_indices(max_total_length=40):
    ak = {}
    ms_star = set()
    ms_2_wk = set()
    rlink = {}
    for n in range(1, max_total_length + 1):
        state = ak_presentation(n)
        if sum(map(len, state)) <= max_total_length:
            for key in symmetric_keys(state):
                ak.setdefault(key, n)
        state = ms_presentation(n, (-2, 1, 2, -1))
        if sum(map(len, state)) <= max_total_length:
            ms_star.update(symmetric_keys(state))
    for k in range(-max_total_length, max_total_length + 1):
        w = word_power((2,), -k) + (-1, 2, 1, 2)
        state = tuple(power.free_reduce(word) for word in ms_presentation(2, w))
        if sum(map(len, state)) <= max_total_length:
            ms_2_wk.update(symmetric_keys(state))
    for n in range(-max_total_length, max_total_length + 1):
        for family, state in rlink_presentations(n).items():
            state = tuple(power.free_reduce(word) for word in state)
            if sum(map(len, state)) <= max_total_length:
                for key in symmetric_keys(state):
                    previous = rlink.setdefault(key, (family, n))
                    if previous != (family, n):
                        # Degenerate small parameters may have several descriptions.
                        rlink[key] = min(previous, (family, n))
    return {"ak": ak, "ms_star": ms_star, "ms_2_wk": ms_2_wk, "rlink": rlink}


def classify(challenge, base_row, indices):
    relators = challenge["initial_relators"]
    key = power.canonical_state(relators)
    total_length = sum(map(len, relators))
    families = []
    proofs = []
    if base_row["published_ms"]:
        families.append("published-miller-schupp")
    ak_n = indices["ak"].get(key)
    if ak_n is not None:
        families.append(f"akbulut-kirby:n={ak_n}")
    rlink = indices["rlink"].get(key)
    if rlink:
        families.append(f"{rlink[0]}:n={rlink[1]}")
    if total_length <= 12:
        proofs.append("length-at-most-12")
    matches = [power.match_relator(word) for word in relators]
    if power.is_miller_schupp_form(relators, matches) and any(
        n == 1 for relator in matches for _, n in relator
    ):
        proofs.append("ms(1,w)-all-w")
    if key in indices["ms_star"]:
        proofs.append("ms(n,w-star)-all-n")
    if key in indices["ms_2_wk"]:
        proofs.append("ms(2,w-k)-all-k")
    if ak_n in (1, 2):
        proofs.append(f"ak({ak_n})")
    if rlink:
        proofs.append("romary-zupan-r-link")
    return {
        **base_row,
        "total_length": total_length,
        "literature_families": ";".join(families),
        "ak_n": ak_n if ak_n is not None else "",
        "rlink_parameter": f"{rlink[0]}:n={rlink[1]}" if rlink else "",
        "proven_ac": bool(proofs),
        "proof_reasons": ";".join(dict.fromkeys(proofs)),
    }


def summarize(rows, manifest):
    family_counts = Counter()
    proof_counts = Counter()
    for row in rows:
        family_counts.update(filter(None, row["literature_families"].split(";")))
        proof_counts.update(filter(None, row["proof_reasons"].split(";")))
    return {
        "manifest_hash": manifest["manifest_hash"],
        "presentation_count": len(rows),
        "proven_ac_count": sum(row["proven_ac"] for row in rows),
        "unlabelled_by_implemented_proofs": sum(not row["proven_ac"] for row in rows),
        "literature_family_counts": dict(sorted(family_counts.items())),
        "proof_reason_counts": dict(sorted(proof_counts.items())),
        "scope_notes": {
            "proven_ac": "union of implemented sufficient conditions, not an exhaustive theorem database",
            "published-miller-schupp": "exact public MS-1190 reconstruction; family membership alone does not imply AC-triviality",
            "thickenable": "not classified: requires a presentation-complex thickenability decision",
            "r-link": "only the explicit representatives in Romary-Zupan Lemmas 3.2 and 4.1 are matched",
            "bridson-lishak": "not classified: no claim that corpus rows come from their constructions",
        },
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", default="competition/tools/verifier/data/manifest.json")
    parser.add_argument("--ms-metadata", default="competition/tools/verifier/data/ms1190_metadata.csv")
    parser.add_argument("--csv", required=True, dest="csv_path")
    parser.add_argument("--summary", required=True)
    args = parser.parse_args(argv)
    with open(args.manifest, encoding="utf-8") as source:
        manifest = json.load(source)
    published = power.load_published_ms_index(args.ms_metadata)
    base_rows = power.analyze_manifest(manifest, published)
    by_id = {row["challenge_id"]: row for row in base_rows}
    indices = build_indices()
    challenges = [c for c in manifest["challenges"] if c["challenge_id"].startswith("ac-")]
    rows = [classify(c, by_id[c["challenge_id"]], indices) for c in challenges]
    csv_path = Path(args.csv_path)
    summary_path = Path(args.summary)
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    summary_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    summary_path.write_text(
        json.dumps(summarize(rows, manifest), ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

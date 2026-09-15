#!/usr/bin/env python3
"""Summarize short-route status from the normalized Web dataset."""

import argparse
from collections import Counter
import csv
import json
from pathlib import Path


def _counts(values):
    return {str(key): value for key, value in sorted(Counter(values).items())}


def analyze(data_dir, classification_path, threshold):
    def load(name, key):
        return json.loads((data_dir / name).read_text(encoding="utf-8"))[key]

    meta = json.loads((data_dir / "dataset-meta.json").read_text(encoding="utf-8"))
    presentations = load("presentations.json", "presentations")
    challenges = load("challenges.json", "challenges")
    solutions = load("solutions.json", "solutions")
    with classification_path.open(encoding="utf-8", newline="") as source:
        families = {row["challenge_id"].removeprefix("ac-"): row["family"]
                    for row in csv.DictReader(source)}

    total_length = {
        row["presentation_id"]: sum(map(len, row["initial_relators"]))
        for row in presentations
    }
    remote = {row["challenge_id"]: row["best_length"]
              for row in challenges if row["best_length"] is not None}
    local = {}
    for row in solutions:
        usable = (row["verification"].get("ok") is True
                  or row["provenance"] == "sair-submission")
        if usable:
            challenge_id = row["challenge_id"]
            local[challenge_id] = min(local.get(challenge_id, 10**9),
                                      len(row["moves"]))

    report = {
        "schema_version": 1,
        "snapshot_time": meta["snapshot_time"],
        "threshold": {"field": "route_length", "operator": "<",
                      "value": threshold},
        "problems": {},
        "initial_total_relator_length_under_threshold": {},
    }
    for problem, prefix in (("ac", "ac-"), ("stable_ac", "sac-")):
        rows = [row for row in challenges
                if row["challenge_id"].startswith(prefix)]
        remote_short = [row for row in rows
                        if remote.get(row["challenge_id"], threshold) < threshold]
        local_short = {row["challenge_id"]: local[row["challenge_id"]]
                       for row in rows
                       if local.get(row["challenge_id"], threshold) < threshold}
        remote_ids = {row["challenge_id"] for row in remote_short}
        local_ids = set(local_short)
        report["problems"][problem] = {
            "solved": sum(row["status"] == "solved" for row in rows),
            "unsolved": sum(row["status"] != "solved" for row in rows),
            "remote_shortest_under_threshold": {
                "count": len(remote_short),
                "by_length": _counts(row["best_length"] for row in remote_short),
                "by_family": _counts(families[row["presentation_id"]]
                                      for row in remote_short),
            },
            "local_shortest_under_threshold": {
                "count": len(local_short),
                "by_length": _counts(local_short.values()),
            },
            "short_route_coverage": {
                "both": len(remote_ids & local_ids),
                "remote_only": len(remote_ids - local_ids),
                "local_only": len(local_ids - remote_ids),
            },
        }

        short_presentations = [row for row in rows
                               if total_length[row["presentation_id"]] < threshold]
        report["initial_total_relator_length_under_threshold"][problem] = {
            "count": len(short_presentations),
            "solved": sum(row["status"] == "solved" for row in short_presentations),
            "unsolved": sum(row["status"] != "solved" for row in short_presentations),
            "by_length": {
                str(length): {
                    "count": len(group),
                    "solved": sum(row["status"] == "solved" for row in group),
                    "unsolved": sum(row["status"] != "solved" for row in group),
                }
                for length in sorted(set(total_length[row["presentation_id"]]
                                         for row in short_presentations))
                for group in [[row for row in short_presentations
                               if total_length[row["presentation_id"]] == length]]
            },
        }
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path("ac-visualizer/data"))
    parser.add_argument("--classification", type=Path,
                        default=Path("solvers/classification/acms-v3-presentations.csv"))
    parser.add_argument("--threshold", type=int, default=20)
    parser.add_argument("--output", type=Path,
                        default=Path("solvers/classification/solution-status-lt20.json"))
    args = parser.parse_args(argv)
    if args.threshold <= 0:
        parser.error("--threshold must be positive")
    report = analyze(args.data_dir, args.classification, args.threshold)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

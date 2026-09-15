"""Batch entry point for theorem-category AC certificate search."""

import argparse
import csv
import json
from pathlib import Path
import sys

from .literature import KNOWN_CATEGORIES, parse_reasons, solve_literature
from .official import verify
from .search import SearchLimits


def build_parser():
    parser = argparse.ArgumentParser(
        prog="acc-literature-solve",
        description="search theorem-covered AC presentations by category")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--classification", required=True)
    parser.add_argument("--output", required=True,
                        help="officially verified TXT paths to create")
    parser.add_argument("--report", required=True,
                        help="JSON report including bounded failures")
    parser.add_argument("--id", action="append", default=[], dest="ids")
    parser.add_argument("--category", choices=sorted(KNOWN_CATEGORIES))
    parser.add_argument("--limit", type=int)
    parser.add_argument("--max-expanded", type=int, default=50_000)
    parser.add_argument("--max-depth", type=int, default=80)
    parser.add_argument("--max-total-length", type=int, default=256)
    parser.add_argument("--time-limit", type=float)
    return parser


def _load_rows(path):
    with open(path, encoding="utf-8", newline="") as source:
        rows = list(csv.DictReader(source))
    required = {"challenge_id", "proven_ac", "proof_reasons"}
    if not rows or not required.issubset(rows[0]):
        raise ValueError("classification is missing required columns")
    return rows


def main(argv=None):
    args = build_parser().parse_args(argv)
    if args.limit is not None and args.limit <= 0:
        raise SystemExit("--limit must be positive")
    if min(args.max_expanded, args.max_depth, args.max_total_length) < 0:
        raise SystemExit("search budgets must be non-negative")
    if args.time_limit is not None and args.time_limit <= 0:
        raise SystemExit("--time-limit must be positive")
    try:
        with open(args.manifest, encoding="utf-8") as source:
            manifest = json.load(source)
        challenge_index = {row["challenge_id"]: row
                           for row in manifest["challenges"]}
        wanted = set(args.ids)
        selected = []
        for row in _load_rows(args.classification):
            reasons = parse_reasons(row["proof_reasons"])
            if row["proven_ac"] != "True":
                continue
            if wanted and row["challenge_id"] not in wanted:
                continue
            if args.category and args.category not in reasons:
                continue
            selected.append((row["challenge_id"], reasons))
        missing = wanted - {cid for cid, _ in selected}
        if missing:
            raise ValueError("IDs are absent or not theorem-covered: %s" %
                             ", ".join(sorted(missing)))
        if args.limit is not None:
            selected = selected[:args.limit]
        if not selected:
            raise ValueError("no theorem-covered challenges selected")
        unknown = [cid for cid, _ in selected if cid not in challenge_index]
        if unknown:
            raise ValueError("classification references unknown IDs: %s" %
                             ", ".join(unknown))
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as exc:
        print("error: %s" % exc, file=sys.stderr)
        return 2

    limits = SearchLimits(args.max_expanded, args.max_depth,
                          args.max_total_length, args.time_limit)
    solutions = []
    report = []
    for position, (cid, reasons) in enumerate(selected, 1):
        challenge = challenge_index[cid]
        attempt = solve_literature(challenge, reasons, limits)
        result = attempt.search
        verified = False
        if result.moves is not None:
            verdict = verify(challenge_index[cid], result.moves,
                             manifest["limits"])
            if not verdict["ok"]:
                print("error: generated path failed official verification: "
                      "%s: %s" % (cid, verdict), file=sys.stderr)
                return 3
            solutions.append((cid, result.moves))
            verified = True
        report.append({
            "challenge_id": cid,
            "theorem_status": "proven_ac",
            "proof_reasons": list(reasons),
            "selected_category": attempt.category,
            "backend": attempt.backend,
            "certificate_status": "verified" if verified else "not_found",
            "search_reason": result.reason,
            "path_length": len(result.moves) if result.moves is not None else None,
            "expanded": result.expanded,
            "visited": result.visited,
            "elapsed_seconds": result.elapsed,
        })
        print("[%d/%d] %s theorem=proven_ac category=%s certificate=%s "
              "reason=%s" % (position, len(selected), cid, attempt.category,
                              "verified" if verified else "not_found",
                              result.reason), file=sys.stderr)

    output = Path(args.output)
    report_path = Path(args.report)
    try:
        output.parent.mkdir(parents=True, exist_ok=True)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        with output.open("w", encoding="utf-8", newline="\n") as target:
            target.write("# Officially verified paths from acc-literature-solve.\n")
            for cid, moves in solutions:
                target.write("%s: [%s]\n" %
                             (cid, ", ".join(map(str, moves))))
        report_path.write_text(
            json.dumps({"selected": len(selected), "verified": len(solutions),
                        "results": report}, indent=2) + "\n",
            encoding="utf-8")
    except OSError as exc:
        print("error: cannot write output: %s" % exc, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

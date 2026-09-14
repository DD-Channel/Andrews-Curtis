"""Command-line batch runner for the quick-coverage search."""

import argparse
import json
from pathlib import Path
import sys

from .official import verify
from .search import SearchLimits, greedy_best_first


def _select(challenges, ids, prefix, limit):
    wanted = set(ids)
    selected = []
    for challenge in challenges:
        cid = challenge["challenge_id"]
        if wanted and cid not in wanted:
            continue
        if prefix and not cid.startswith(prefix):
            continue
        selected.append(challenge)
        if limit is not None and len(selected) >= limit:
            break
    missing = wanted - {c["challenge_id"] for c in selected}
    if missing:
        raise ValueError("unknown or filtered challenge ids: %s"
                         % ", ".join(sorted(missing)))
    return selected


def _format_solution(challenge_id, moves):
    return "%s: [%s]\n" % (challenge_id, ", ".join(map(str, moves)))


def build_parser():
    parser = argparse.ArgumentParser(
        prog="acc-search", description="bounded ACC quick-coverage search")
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--id", action="append", default=[], dest="ids",
                        help="challenge ID; repeat to select several")
    parser.add_argument("--prefix", help="select challenge IDs by prefix")
    parser.add_argument("--limit", type=int, help="maximum selected challenges")
    parser.add_argument("--output", required=True,
                        help="verified TXT solutions to create")
    parser.add_argument("--max-expanded", type=int, default=50_000)
    parser.add_argument("--max-depth", type=int, default=80)
    parser.add_argument("--max-total-length", type=int, default=256)
    parser.add_argument("--time-limit", type=float,
                        help="seconds per challenge")
    parser.add_argument("--direct-stable", action="store_true",
                        help="search all Stable AC moves instead of AC plus suffix")
    return parser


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
        selected = _select(manifest["challenges"], args.ids,
                           args.prefix, args.limit)
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as exc:
        print("error: %s" % exc, file=sys.stderr)
        return 2
    if not selected:
        print("error: no challenges selected", file=sys.stderr)
        return 2
    if len(selected) > 500:
        print("error: selected %d challenges; use --prefix/--limit/--id to "
              "keep one submission at or below the official 500-line limit"
              % len(selected), file=sys.stderr)
        return 2

    limits = SearchLimits(args.max_expanded, args.max_depth,
                          args.max_total_length, args.time_limit)
    solutions = []
    total_expanded = 0
    for position, challenge in enumerate(selected, 1):
        cid = challenge["challenge_id"]
        result = greedy_best_first(
            challenge, limits, direct_stable=args.direct_stable)
        total_expanded += result.expanded
        if result.moves is not None:
            verdict = verify(challenge, result.moves, manifest["limits"])
            if not verdict["ok"]:
                print("error: internally found path failed official verification: "
                      "%s: %s" % (cid, verdict), file=sys.stderr)
                return 3
            solutions.append((cid, result.moves))
            status = "solved length=%d" % len(result.moves)
        else:
            status = "unsolved reason=%s" % result.reason
        print("[%d/%d] %s %s expanded=%d visited=%d elapsed=%.3fs"
              % (position, len(selected), cid, status, result.expanded,
                 result.visited, result.elapsed), file=sys.stderr)

    output = Path(args.output)
    try:
        output.parent.mkdir(parents=True, exist_ok=True)
        with output.open("w", encoding="utf-8", newline="\n") as target:
            target.write("# Verified paths produced by acc-search.\n")
            for cid, moves in solutions:
                target.write(_format_solution(cid, moves))
    except OSError as exc:
        print("error: cannot write %s: %s" % (output, exc), file=sys.stderr)
        return 2

    print("summary selected=%d solved=%d expanded=%d output=%s"
          % (len(selected), len(solutions), total_expanded, output),
          file=sys.stderr)
    return 0

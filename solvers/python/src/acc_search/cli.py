"""Command-line batch runner for the quick-coverage search."""

import argparse
import json
from pathlib import Path
import sys

from verifier import core

from .official import verify
from .ms import identify, load_index
from .search import (
    SearchLimits,
    bidirectional_layered_breadth_first,
    greedy_best_first,
    layered_breadth_first,
)
from .substitution import greedy_substitution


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
    parser.add_argument("--algorithm", choices=("greedy", "layered-bfs",
                                                 "bidirectional-bfs",
                                                 "substitution",
                                                 "ms-substitution",
                                                 "ms-substitution-fast"),
                        default="greedy")
    parser.add_argument(
        "--ms-metadata",
        default="competition/tools/verifier/data/ms1190_metadata.csv",
        help="public MS-1190 metadata used by ms-substitution")
    parser.add_argument("--ms-status", choices=("open", "uncertified", "certified"),
                        help="keep only recognized MS instances with this freeze status")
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
                           args.prefix, None)
        ms_index = None
        if (args.algorithm in ("ms-substitution", "ms-substitution-fast")
                or args.ms_status):
            ms_index = load_index(args.ms_metadata)
            recognized = []
            for challenge in selected:
                instance = identify(challenge, ms_index)
                if instance is None:
                    if args.ids and args.algorithm in (
                            "ms-substitution", "ms-substitution-fast"):
                        raise ValueError("not a recognized Miller--Schupp instance: %s"
                                         % challenge["challenge_id"])
                    continue
                if args.ms_status and instance.status_at_freeze != args.ms_status:
                    continue
                recognized.append(challenge)
            selected = recognized
        if args.limit is not None:
            selected = selected[:args.limit]
        if args.algorithm in ("substitution", "ms-substitution",
                              "ms-substitution-fast"):
            unsupported = [challenge["challenge_id"] for challenge in selected
                           if challenge["move_spec_version"]
                           != core.MOVE_SPEC_VERSION]
            if unsupported:
                raise ValueError(
                    "substitution search supports AC challenges only: %s"
                    % ", ".join(unsupported))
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
        if args.algorithm == "ms-substitution-fast":
            try:
                from .fast_substitution import greedy_substitution_fast
            except ImportError as exc:
                print("error: %s" % exc, file=sys.stderr)
                return 2
            result = greedy_substitution_fast(challenge, limits)
        elif args.algorithm in ("substitution", "ms-substitution"):
            result = greedy_substitution(challenge, limits)
        elif args.algorithm == "layered-bfs":
            result = layered_breadth_first(
                challenge, limits, direct_stable=args.direct_stable)
        elif args.algorithm == "bidirectional-bfs":
            result = bidirectional_layered_breadth_first(
                challenge, limits, direct_stable=args.direct_stable)
        else:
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

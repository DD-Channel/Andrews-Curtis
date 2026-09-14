"""Run bounded AC-Solver classical search and verify every emitted path."""

import argparse
import json
from pathlib import Path
import sys
import time

from verifier import core

from adapter import run_search


def _known_lengths(path):
    with open(path, encoding="utf-8") as source:
        document = json.load(source)
    return {
        row["challengeId"]: row["currentBestLength"]
        for row in document["data"]["items"]
        if row["status"] == "solved" and row["currentBestLength"] is not None
    }


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--known-lengths",
                        help="SAIR progress JSON used to select solved short cases")
    parser.add_argument("--max-known-length", type=int)
    parser.add_argument("--id", action="append", default=[], dest="ids")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("--algorithm", choices=("greedy",), default="greedy")
    parser.add_argument("--max-nodes", type=int, default=100_000)
    parser.add_argument("--max-relator-length", type=int, default=24)
    parser.add_argument("--upstream", default="solvers/external/AC-Solver")
    parser.add_argument("--output", required=True)
    parser.add_argument("--report", required=True)
    args = parser.parse_args(argv)
    if min(args.limit, args.max_nodes, args.max_relator_length) <= 0:
        parser.error("limits must be positive")

    with open(args.manifest, encoding="utf-8") as source:
        manifest = json.load(source)
    challenges = [row for row in manifest["challenges"]
                  if row["move_spec_version"] == core.MOVE_SPEC_VERSION]
    by_id = {row["challenge_id"]: row for row in challenges}
    known = _known_lengths(args.known_lengths) if args.known_lengths else {}
    if args.ids:
        missing = sorted(set(args.ids) - set(by_id))
        if missing:
            parser.error("unknown AC IDs: %s" % ", ".join(missing))
        selected = [by_id[cid] for cid in args.ids]
    else:
        if not known:
            parser.error("use --id or --known-lengths")
        selected = [row for row in challenges if row["challenge_id"] in known]
        if args.max_known_length is not None:
            selected = [row for row in selected
                        if known[row["challenge_id"]] <= args.max_known_length]
        selected.sort(key=lambda row: (known[row["challenge_id"]],
                                       row["challenge_id"]))
    selected = selected[:args.limit]
    if not selected:
        parser.error("no challenges selected")

    results = []
    solutions = []
    for challenge in selected:
        started = time.monotonic()
        moves = run_search(challenge, args.upstream, args.algorithm,
                           args.max_nodes, args.max_relator_length)
        elapsed = time.monotonic() - started
        verdict = None
        if moves is not None:
            verdict = core.verify(challenge, moves, core.MOVE_SPEC_VERSION,
                                  manifest["limits"])
            if not verdict["ok"]:
                raise RuntimeError("translated path failed verification for %s: %r"
                                   % (challenge["challenge_id"], verdict))
            solutions.append((challenge["challenge_id"], moves))
        result = {
            "challenge_id": challenge["challenge_id"],
            "known_best_length": known.get(challenge["challenge_id"]),
            "solved": moves is not None,
            "path_length": len(moves) if moves is not None else None,
            "elapsed_seconds": round(elapsed, 6),
        }
        results.append(result)
        print(json.dumps(result, sort_keys=True), file=sys.stderr)

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8", newline="\n") as target:
        target.write("# AC-Solver paths translated and officially verified.\n")
        for challenge_id, moves in solutions:
            target.write("%s: [%s]\n"
                         % (challenge_id, ", ".join(map(str, moves))))
    report = {
        "upstream_commit": "fd65d8f6464eb6ebc4d4814051b36eafdf4028ad",
        "algorithm": args.algorithm,
        "max_nodes": args.max_nodes,
        "max_relator_length": args.max_relator_length,
        "selected": len(selected),
        "solved": len(solutions),
        "results": results,
    }
    report_path = Path(args.report)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n",
                           encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Dependency-free client for the SAIR ACC public API."""

import argparse
from http.client import IncompleteRead
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

BASE = "https://api.sair.foundation/api/public/v1/competitions/acc"
USER_AGENT = "sair-acc-api-skill/1.0"


def api_key():
    value = os.environ.get("SAIR_API_KEY", "").strip()
    if not value:
        raise SystemExit("SAIR_API_KEY is not set")
    return value


def request(path, method="GET", body=None, binary=False):
    headers = {
        "Authorization": "Bearer " + api_key(),
        "Accept": "application/json",
        "User-Agent": USER_AGENT,
    }
    data = None
    if body is not None:
        data = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urlopen(req, timeout=60) as response:
            raw = response.read()
            return raw if binary else json.loads(raw)
    except HTTPError as exc:
        raw = exc.read()
        try:
            detail = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            detail = {"error": {"message": raw.decode("utf-8", "replace")[:1000]}}
        print(json.dumps(detail, ensure_ascii=False, indent=2), file=sys.stderr)
        raise SystemExit(f"SAIR API returned HTTP {exc.code}") from None
    except IncompleteRead as exc:
        raise SystemExit(
            f"SAIR API response ended early ({len(exc.partial)} bytes received); "
            "check submission history before retrying a POST"
        ) from None
    except URLError as exc:
        raise SystemExit(f"SAIR API request failed: {exc.reason}") from None


def emit(value, output=None):
    rendered = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    if output:
        Path(output).write_text(rendered, encoding="utf-8")
    else:
        sys.stdout.write(rendered)


def data_of(response):
    if not isinstance(response, dict) or "data" not in response:
        raise SystemExit("SAIR API response has no data field")
    return response["data"]


def validate_submission(path, manifest):
    submission = Path(path).resolve()
    manifest = Path(manifest).resolve()
    repo = next((parent for parent in manifest.parents
                 if (parent / "competition/tools/verifier/__init__.py").is_file()), None)
    if repo is None:
        raise SystemExit("manifest is not inside an Andrews-Curtis checkout")
    tools_dir = repo / "competition" / "tools"
    env = dict(os.environ, PYTHONPATH=str(tools_dir))
    cmd = [sys.executable, "-m", "verifier", "--manifest", str(manifest),
           "--submission", str(submission), "--pretty"]
    result = subprocess.run(cmd, cwd=repo, env=env, check=False)
    if result.returncode:
        raise SystemExit("local verifier rejected the submission")


def check_remote_preconditions(text, note):
    participation = data_of(request("/me"))
    if not participation.get("canSubmit"):
        reason = participation.get("submitBlockedReason") or "account is not eligible"
        raise SystemExit("submission blocked by SAIR: " + reason)
    spec = data_of(request("/submission-spec"))
    if not spec.get("submissionOpen"):
        reason = spec.get("submitBlockedReason") or "submissions are not open"
        raise SystemExit("submission blocked by SAIR: " + reason)
    limits = spec.get("limits", {})
    raw_size = len(text.encode("utf-8"))
    if raw_size > limits.get("maxBodyBytes", raw_size):
        raise SystemExit("submission exceeds current SAIR byte limit")
    if len(note.strip()) > limits.get("maxNotesChars", len(note.strip())):
        raise SystemExit("submission note exceeds current SAIR character limit")

    ids = []
    for line in text.splitlines():
        content = line.partition("#")[0].strip()
        if content:
            ids.append(content.partition(":")[0].strip())
    if len(ids) > limits.get("maxSolutions", len(ids)):
        raise SystemExit("submission exceeds current SAIR solution limit")
    if len(ids) != len(set(ids)):
        raise SystemExit("SAIR API batches cannot contain duplicate challenge IDs")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("me")
    sub.add_parser("spec")
    snap = sub.add_parser("snapshot")
    snap.add_argument("--problem", choices=("ac", "stable_ac"), required=True)
    snap.add_argument("--include-initial-relators", action="store_true")
    snap.add_argument("--output")
    listing = sub.add_parser("list")
    listing.add_argument("--limit", type=int, choices=range(1, 101), default=20)
    listing.add_argument("--cursor")
    status = sub.add_parser("status")
    status.add_argument("submission_id")
    download = sub.add_parser("download")
    download.add_argument("submission_id")
    download.add_argument("--output", required=True)
    submit = sub.add_parser("submit")
    submit.add_argument("submission")
    submit.add_argument("--manifest", required=True)
    submit.add_argument("--note")
    submit.add_argument("--yes", action="store_true",
                        help="confirm the quota-consuming external submission")
    args = parser.parse_args()

    if args.command == "me":
        emit(request("/me"))
    elif args.command == "spec":
        emit(request("/submission-spec"))
    elif args.command == "snapshot":
        query = {"problem": args.problem}
        if args.include_initial_relators:
            query["include"] = "initialRelators"
        emit(request("/discoveries/snapshot?" + urlencode(query)), args.output)
    elif args.command == "list":
        query = {"limit": args.limit}
        if args.cursor:
            query["cursor"] = args.cursor
        emit(request("/submissions/mine?" + urlencode(query)))
    elif args.command == "status":
        emit(request("/submissions/" + quote(args.submission_id, safe="")))
    elif args.command == "download":
        raw = request("/submissions/" + quote(args.submission_id, safe="") +
                      "/download", binary=True)
        Path(args.output).write_bytes(raw)
    elif args.command == "submit":
        if not args.yes:
            raise SystemExit("submission not sent: pass --yes after explicit authorization")
        text = Path(args.submission).read_text(encoding="utf-8-sig")
        note = args.note or ""
        validate_submission(args.submission, args.manifest)
        check_remote_preconditions(text, note)
        body = {"payload": {"text": text}}
        if note.strip():
            body["meta"] = {"description": note.strip()}
        emit(request("/submissions", method="POST", body=body))


if __name__ == "__main__":
    main()

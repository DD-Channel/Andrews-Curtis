# ACC public API reference

Sources checked 2026-09-14:

- Guide: https://competition.sair.foundation/competitions/acc/api
- Live OpenAPI document: https://api.sair.foundation/openapi.json
- Base URL: `https://api.sair.foundation/api/public/v1`

The competition guide is authoritative for ACC-specific behavior. The live
OpenAPI document exposes the generic submission request shape but may omit
some ACC-specific routes. Fetch current `submission-spec` before writing.

## Authentication and envelope

Send `Authorization: Bearer $SAIR_API_KEY`. Keys are created at
https://competition.sair.foundation/profile/api-keys.

Send an explicit, truthful client `User-Agent`. Cloudflare rejects Python
`urllib`'s default browser signature with HTTP 403 / Error 1010; the bundled
client uses `sair-acc-api-skill/1.0`.

For local persistence, use the installed dotenvx with ignored `.env.sair` and
`.env.keys` files as documented in `SKILL.md`. `.env.sair` contains the encrypted
value; `.env.keys` contains the private decryption key. Keep both local and use
`dotenvx run --redact -- ...` to inject only into the requested process.

Successful JSON responses use an envelope whose payload is normally under
`data`. Errors use `error.code`, `error.message`, and optional `error.details`.

Scopes: `competition.read` covers challenges, eligibility, standings, and
submissions; `competition.write` covers creating submissions.

## ACC endpoints

| Operation | Method and path | Notes |
|---|---|---|
| Eligibility | `GET /competitions/acc/me` | Inspect `data.canSubmit` and blocked reason |
| Current contract | `GET /competitions/acc/submission-spec` | Limits, move hashes, open state |
| Full progress | `GET /competitions/acc/discoveries/snapshot?problem=ac` | Or `stable_ac` |
| Filtered progress | `GET /competitions/acc/discoveries` | Supports challenge filters |
| Submit | `POST /competitions/acc/submissions` | `202 Accepted` means queued |
| Submission | `GET /competitions/acc/submissions/{id}` | Status and results |
| History | `GET /competitions/acc/submissions/mine?limit=20&cursor=...` | Check after ambiguous POST |
| Original file | `GET /competitions/acc/submissions/{id}/download` | Binary response |
| Leaderboard | `GET /competitions/acc/leaderboard` | Published standings |
| My standing | `GET /competitions/acc/leaderboard/me` | Team standing |

For progress, add `include=initialRelators` when signed-integer initial words
are needed. Snapshot returns the full scored pool in `data.items`.

## Submission body

```json
{"payload":{"text":"ac-00001: [0, 2, 6]\n"},"meta":{"description":"optional note"}}
```

Preserve the original UTF-8 TXT as `payload.text`; omit `meta` without a note.
A batch can mix `ac-` and `sac-` IDs, but each challenge ID occurs at most once.
Read limits dynamically: the API contract wins over locally documented values.

Save `data.submissionId`. Status is `queued`, `running`, `complete`, or
`failed`. Respect `Retry-After`; stop on `complete` or `failed`. Completion does
not mean all `data.results` have `ok=true`. If POST outcome is ambiguous, query
history before retrying because a second accepted POST consumes quota again.

## Local verifier

```sh
PYTHONPATH=competition/tools python3 -m verifier \
  --manifest competition/tools/verifier/data/manifest.json \
  --submission submission.txt --pretty
```

Require exit code 0 before submitting. This does not register a submission or
replace the server-side verdict.

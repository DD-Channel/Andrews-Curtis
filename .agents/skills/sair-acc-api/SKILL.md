---
name: sair-acc-api
description: Use the SAIR public API for the Andrews-Curtis Challenge to inspect participation and limits, query challenge progress, validate and submit Discovery TXT batches, track results, list history, or download original submissions. Use for ACC API operations; do not use it for Proof Track publication.
---

# SAIR ACC API

From the repository root, run the bundled client for repeatable requests:

```sh
python3 .agents/skills/sair-acc-api/scripts/sair_acc.py --help
```

Read
[references/api.md](references/api.md) when request/response fields, scopes,
status handling, or endpoint selection matter.

## Authentication

Require `SAIR_API_KEY` in the client process environment. Never print it, pass
it as a CLI argument, commit it, or add it to a command that might be logged.
Use the installed dotenvx CLI to keep encrypted, Git-ignored `.env.sair` and
`.env.keys` files in the repository root.

Create or replace the encrypted copy interactively. Do not use `dotenvx set`
for this secret because its value argument may be visible in process listings.
Do not ask the user to paste the key into chat:

```sh
umask 077
read -rsp 'SAIR API key: ' SAIR_API_KEY; printf '\n'
printf 'SAIR_API_KEY=%s\n' "$SAIR_API_KEY" > .env.sair
unset SAIR_API_KEY
dotenvx encrypt --no-native -f .env.sair -fk .env.keys
chmod 600 .env.sair .env.keys
```

The plaintext exists briefly before `encrypt` replaces it, so do not interrupt
that sequence. Confirm `.env.sair` contains an `encrypted:` value afterward.
`.env.keys` contains the private decryption key and is the more sensitive file.

Inject the secret only into the requested command:

```sh
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- \
  python3 .agents/skills/sair-acc-api/scripts/sair_acc.py me
```

Run commands from the repository root so dotenvx finds the adjacent `.env.keys`.
Do not export `DOTENV_PRIVATE_KEY`, copy `.env.keys`, or commit either local
file. If dotenvx is unavailable, stop and report it instead of falling back to
plaintext persistence.

Keys are created at `https://competition.sair.foundation/profile/api-keys`.
The key needs `competition.read` for reads and `competition.write` for
submissions. Registration and active team membership are separate requirements.

## Workflow

For reads, run the requested command directly. Before a submission:

1. Fetch `me` and `spec`; do not hard-code mutable eligibility or limits.
2. Run the repository's official local verifier against the official manifest.
3. Confirm that the file contains the intended challenge IDs and no duplicates.
4. Show the user the file path, solution count, byte count, and optional note.
5. Submit only when the user explicitly requests the external submission. Use
   `submit ... --yes`; do not infer authorization from requests to validate,
   prepare, inspect, or explain a submission.
6. Save the returned `data.submissionId`, then query `status` until `complete`
   or `failed`. Inspect every result, because completion can contain failures.

An accepted batch consumes daily quota even if verification fails. Never retry
a POST automatically after a timeout or ambiguous response; check `list` first.
Website and API submissions share the team quota.

The client intentionally has no delete command. Do not perform destructive or
Proof Track operations through undocumented endpoints.

## Useful commands

```sh
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- python3 .agents/skills/sair-acc-api/scripts/sair_acc.py me
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- python3 .agents/skills/sair-acc-api/scripts/sair_acc.py spec
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- python3 .agents/skills/sair-acc-api/scripts/sair_acc.py snapshot --problem ac --output progress.json
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- python3 .agents/skills/sair-acc-api/scripts/sair_acc.py list
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- python3 .agents/skills/sair-acc-api/scripts/sair_acc.py status SUBMISSION_ID
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- python3 .agents/skills/sair-acc-api/scripts/sair_acc.py download SUBMISSION_ID --output submission.txt
dotenvx run --redact --strict --no-native -f .env.sair -fk .env.keys -- python3 .agents/skills/sair-acc-api/scripts/sair_acc.py submit submission.txt --manifest competition/tools/verifier/data/manifest.json --note 'description' --yes
```

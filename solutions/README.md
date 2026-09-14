# Verified solution archives

This directory records Discovery Track solution batches that were accepted by
the official local verifier and the SAIR service. Runtime logs, experiments,
and mutable API snapshots remain under the ignored `runs/` directory.

Each archived TXT file is directly replayable with the official verifier:

```sh
PYTHONPATH=competition/tools python3 -m verifier \
  --manifest competition/tools/verifier/data/manifest.json \
  --submission solutions/discovery/FILE.txt --pretty
```

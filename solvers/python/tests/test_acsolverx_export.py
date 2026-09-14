import csv
import json

import pytest

from solvers.integrations.acsolverx.export_dataset import main


def _inputs(tmp_path, word=None):
    word = word or [1]
    classifications = tmp_path / "classifications.csv"
    with classifications.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=(
            "challenge_id", "family", "ms_status_at_freeze"),
                              lineterminator="\n")
        writer.writeheader()
        writer.writerow({"challenge_id": "ac-one", "family": "unclassified",
                         "ms_status_at_freeze": ""})
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"challenges": [{
        "challenge_id": "ac-one", "initial_relators": [word, [2]]
    }]}), encoding="utf-8")
    return manifest, classifications


def test_export_rejects_unknown_requested_id(tmp_path):
    manifest, classifications = _inputs(tmp_path)
    ids = tmp_path / "ids.txt"
    ids.write_text("ac-missing\n", encoding="utf-8")
    with pytest.raises(ValueError, match="unknown IDs: ac-missing"):
        main(["--manifest", str(manifest),
              "--classifications", str(classifications),
              "--ids-file", str(ids), "--output", str(tmp_path / "out.txt")])


def test_export_rejects_requested_id_excluded_by_filters(tmp_path):
    manifest, classifications = _inputs(tmp_path)
    ids = tmp_path / "ids.txt"
    ids.write_text("ac-one\n", encoding="utf-8")
    with pytest.raises(ValueError, match="IDs excluded by filters: ac-one"):
        main(["--manifest", str(manifest),
              "--classifications", str(classifications),
              "--family", "miller-schupp", "--ids-file", str(ids),
              "--output", str(tmp_path / "out.txt")])


def test_export_validates_before_replacing_existing_output(tmp_path):
    manifest, classifications = _inputs(tmp_path, [1, 1, 1])
    output = tmp_path / "out.txt"
    output.write_text("keep me\n", encoding="utf-8")
    with pytest.raises(ValueError, match="exceeds max relator length"):
        main(["--manifest", str(manifest),
              "--classifications", str(classifications),
              "--max-length", "2", "--output", str(output)])
    assert output.read_text(encoding="utf-8") == "keep me\n"


def test_export_writes_matching_data_and_id_order(tmp_path):
    manifest, classifications = _inputs(tmp_path)
    output = tmp_path / "out.txt"
    ids_output = tmp_path / "out.ids"
    main(["--manifest", str(manifest),
          "--classifications", str(classifications),
          "--output", str(output), "--ids-output", str(ids_output)])
    assert ids_output.read_text(encoding="utf-8") == "ac-one\n"
    assert output.read_text(encoding="utf-8").startswith("[1, 0")

import csv
import json

from acc_search.literature_cli import main


def test_literature_cli_separates_theorem_and_certificate_status(tmp_path):
    manifest = {
        "limits": {"max_path_length": 100, "max_total_relator_length": 100,
                   "max_work": 10_000},
        "challenges": [{
            "challenge_id": "ac-test", "move_spec_version": "ac-r2-v1",
            "initial_relators": [[1, 2], [2]],
            "target_relators": [[1], [2]],
        }],
    }
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    classification = tmp_path / "classification.csv"
    with classification.open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(
            target, fieldnames=("challenge_id", "proven_ac", "proof_reasons"))
        writer.writeheader()
        writer.writerow({"challenge_id": "ac-test", "proven_ac": "True",
                         "proof_reasons": "length-at-most-12"})
    output = tmp_path / "solutions.txt"
    report = tmp_path / "report.json"

    assert main(["--manifest", str(manifest_path),
                 "--classification", str(classification),
                 "--output", str(output), "--report", str(report),
                 "--max-expanded", "20", "--max-depth", "2"]) == 0
    assert "ac-test: [3]" in output.read_text(encoding="utf-8")
    result = json.loads(report.read_text(encoding="utf-8"))["results"][0]
    assert result["theorem_status"] == "proven_ac"
    assert result["certificate_status"] == "verified"

    bounded_output = tmp_path / "bounded.txt"
    bounded_report = tmp_path / "bounded.json"
    assert main(["--manifest", str(manifest_path),
                 "--classification", str(classification),
                 "--output", str(bounded_output),
                 "--report", str(bounded_report),
                 "--max-expanded", "0", "--max-depth", "2"]) == 0
    bounded = json.loads(
        bounded_report.read_text(encoding="utf-8"))["results"][0]
    assert bounded["theorem_status"] == "proven_ac"
    assert bounded["certificate_status"] == "not_found"
    assert bounded["search_reason"] == "node_budget"

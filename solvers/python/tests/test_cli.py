import json

from acc_search.cli import main


def test_cli_writes_only_verified_solution(tmp_path):
    manifest = {
        "limits": {
            "max_path_length": 100_000,
            "max_total_relator_length": 10_000,
            "max_work": 5_000_000,
        },
        "challenges": [{
            "challenge_id": "ac-test",
            "move_spec_version": "ac-r2-v1",
            "initial_relators": [[1, 2], [2]],
            "target_relators": [[1], [2]],
        }],
    }
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    output = tmp_path / "submission.txt"

    assert main(["--manifest", str(manifest_path), "--output", str(output),
                 "--max-expanded", "20", "--max-depth", "3"]) == 0
    assert "ac-test: [3]" in output.read_text(encoding="utf-8")

    assert main(["--manifest", str(manifest_path), "--output", str(output),
                 "--algorithm", "layered-bfs", "--max-expanded", "20",
                 "--max-depth", "1"]) == 0
    assert "ac-test: [3]" in output.read_text(encoding="utf-8")

    assert main(["--manifest", str(manifest_path), "--output", str(output),
                 "--algorithm", "bidirectional-bfs", "--max-expanded", "20",
                 "--max-depth", "1"]) == 0
    assert "ac-test: [3]" in output.read_text(encoding="utf-8")


def test_cli_runs_substitution_without_ms_metadata_match(tmp_path):
    manifest = {
        "limits": {
            "max_path_length": 100_000,
            "max_total_relator_length": 10_000,
            "max_work": 5_000_000,
        },
        "challenges": [{
            "challenge_id": "ac-custom",
            "move_spec_version": "ac-r2-v1",
            "initial_relators": [[1, 2], [2]],
            "target_relators": [[1], [2]],
        }],
    }
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    output = tmp_path / "submission.txt"

    assert main(["--manifest", str(manifest_path), "--output", str(output),
                 "--algorithm", "substitution", "--max-expanded", "20",
                 "--max-depth", "3"]) == 0
    assert "ac-custom:" in output.read_text(encoding="utf-8")


def test_cli_rejects_substitution_for_stable_ac(tmp_path, capsys):
    manifest = {
        "limits": {},
        "challenges": [{
            "challenge_id": "sac-custom",
            "move_spec_version": "sac-r8-v1",
            "initial_relators": [[1, 2], [2]],
        }],
    }
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

    assert main(["--manifest", str(manifest_path),
                 "--output", str(tmp_path / "submission.txt"),
                 "--algorithm", "substitution"]) == 2
    assert "supports AC challenges only" in capsys.readouterr().err


def test_cli_rejects_more_than_one_submission_batch(tmp_path):
    manifest = {
        "limits": {},
        "challenges": [
            {"challenge_id": "ac-%05d" % i} for i in range(501)
        ],
    }
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

    assert main(["--manifest", str(manifest_path),
                 "--output", str(tmp_path / "submission.txt")]) == 2

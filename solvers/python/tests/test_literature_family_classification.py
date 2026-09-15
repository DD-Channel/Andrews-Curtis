import importlib.util
import sys
from pathlib import Path


CLASSIFICATION = Path(__file__).parents[2] / "classification"
sys.path.insert(0, str(CLASSIFICATION))
SCRIPT = CLASSIFICATION / "classify_literature_families.py"
SPEC = importlib.util.spec_from_file_location("literature_families", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def challenge(relators):
    return {"challenge_id": "ac-test", "initial_relators": relators}


def base():
    return {
        "challenge_id": "ac-test",
        "structural_family": "none",
        "relation_category": "none",
        "published_ms": False,
        "published_ms_sequence": "",
        "published_ms_n": "",
        "r0_length": 1,
        "r1_length": 1,
        "r0_matches": "",
        "r1_matches": "",
    }


def test_recognizes_ak_and_length_theorems_under_generator_symmetry():
    indices = MODULE.build_indices()
    row = MODULE.classify(challenge(MODULE.ak_presentation(2)), base(), indices)
    assert row["ak_n"] == 2
    assert row["proven_ac"] is True
    assert "ak(2)" in row["proof_reasons"]
    assert "length-at-most-12" in row["proof_reasons"]


def test_recognizes_three_proven_ms_subfamilies():
    indices = MODULE.build_indices()
    cases = [
        (MODULE.ms_presentation(1, (2, -2)), "ms(1,w)-all-w"),
        (MODULE.ms_presentation(4, (-2, 1, 2, -1)), "ms(n,w-star)-all-n"),
        (MODULE.ms_presentation(2, MODULE.word_power((2,), -3) + (-1, 2, 1, 2)), "ms(2,w-k)-all-k"),
    ]
    for relators, reason in cases:
        row = MODULE.classify(challenge(relators), base(), indices)
        assert reason in row["proof_reasons"]


def test_recognizes_explicit_romary_zupan_representatives():
    indices = MODULE.build_indices()
    for state in MODULE.rlink_presentations(2).values():
        row = MODULE.classify(challenge(state), base(), indices)
        assert "romary-zupan-r-link" in row["proof_reasons"]

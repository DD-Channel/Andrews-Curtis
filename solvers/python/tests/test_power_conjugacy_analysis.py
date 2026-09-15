import importlib.util
from pathlib import Path


SCRIPT = Path(__file__).parents[2] / "classification" / "analyze_power_conjugacy.py"
SPEC = importlib.util.spec_from_file_location("power_conjugacy_analysis", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_matches_exact_rotation_inverse_and_swapped_generators():
    x_by_y = MODULE.template(1, 2, 3)
    y_by_x = MODULE.template(2, 1, 2)
    assert MODULE.match_relator(x_by_y) == [("x_by_y", 3)]
    assert MODULE.match_relator(x_by_y[2:] + x_by_y[:2]) == [("x_by_y", 3)]
    assert MODULE.match_relator(MODULE.inverse(x_by_y)) == [("x_by_y", 3)]
    assert MODULE.match_relator(y_by_x) == [("y_by_x", 2)]


def test_rejects_near_misses_and_classifies_relator_positions():
    assert MODULE.match_relator((-2, -2, -1, 2, 1, 1)) == []
    assert MODULE.classify_matches([[('x_by_y', 2)], []]) == "r0_only"
    assert MODULE.classify_matches([[], [('y_by_x', 2)]]) == "r1_only"
    assert MODULE.classify_matches([[('x_by_y', 2)], [('y_by_x', 4)]]) == "both_xy_swapped"
    assert MODULE.classify_matches([[('x_by_y', 2)], [('x_by_y', 4)]]) == "both_same_orientation"


def test_distinguishes_ms_form_from_paired_bs_and_provenance():
    bs_xy = MODULE.template(1, 2, 2)
    companion = (1, 2, -1, 2, 1)
    row = MODULE.analyze_challenge(
        {"challenge_id": "ac-test", "initial_relators": [bs_xy, companion]}
    )
    assert row["structural_family"] == "miller-schupp-form"
    assert row["published_ms"] is False

    paired = MODULE.analyze_challenge(
        {
            "challenge_id": "ac-paired",
            "initial_relators": [bs_xy, MODULE.template(2, 1, 3)],
        }
    )
    assert paired["structural_family"] == "paired-bs"

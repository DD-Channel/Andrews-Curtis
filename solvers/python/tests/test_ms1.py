import csv

from verifier import core

from acc_search.ms1 import (
    compile_ms1,
    compile_rewrite_plan,
    normal_form_parameters,
    plan_rewrites,
    rewrite_sites,
    recognize_words,
)
from acc_search.symmetry import image_state


def test_four_rules_reach_separated_normal_form():
    plan = plan_rewrites((2, 1, -2, -1, 2, 1))
    assert rewrite_sites(plan.initial)
    assert not rewrite_sites(plan.final)
    assert plan.steps


def test_all_public_ms1_words_have_a_terminating_rewrite_plan():
    path = "competition/tools/verifier/data/ms1190_metadata.csv"
    with open(path, encoding="utf-8", newline="") as source:
        words = [tuple(map(int, row["w_vector"].split()))
                 for row in csv.DictReader(source) if row["n"] == "1"]
    assert words
    for word in words:
        plan = plan_rewrites(word)
        assert not rewrite_sites(plan.final)
        assert normal_form_parameters(plan.final) is not None


def test_all_public_ms1_rewrite_plans_compile_to_atomic_moves():
    path = "competition/tools/verifier/data/ms1190_metadata.csv"
    with open(path, encoding="utf-8", newline="") as source:
        words = [tuple(map(int, row["w_vector"].split()))
                 for row in csv.DictReader(source) if row["n"] == "1"]
    for word in words:
        compiled = compile_rewrite_plan(word)
        state = compiled.initial_state
        for move in compiled.moves:
            state = core.apply_move(state, move)
        assert state == compiled.final_state


def test_recognize_word_from_symmetric_presentation():
    word = (2, 1, -2, -1)
    challenge = {
        "initial_relators": [
            [-2, -2, 1, 2, -1],
            list(reversed([1] + list(core.invert(word)))),
        ]
    }
    assert recognize_words(challenge)


def test_complete_template_transports_to_a_symmetric_representative():
    word = (1, 2, -1)
    standard = ((-1, 2, 1, -2, -2),
                core.free_reduce((1,) + core.invert(word)))
    initial = image_state(standard, True, -1, 1, True)
    challenge = {"move_spec_version": "ac-r2-v1",
                 "initial_relators": initial,
                 "target_relators": [[1], [2]]}
    result = compile_ms1(challenge)
    assert result.moves is not None
    state = initial
    for move in result.moves:
        state = core.apply_move(state, move)
    assert state == ((1,), (2,))

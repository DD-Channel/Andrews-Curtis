import numpy as np

from verifier import core

from solvers.integrations.ac_solver.adapter import (
    ACTION_TO_OFFICIAL,
    finish_trivial_state,
    load_search,
    run_search,
    translate_path,
)


UPSTREAM = "solvers/external/AC-Solver"


def test_upstream_actions_match_official_moves():
    load_search(UPSTREAM, "greedy")
    from ac_solver.envs.ac_moves import ACMove

    initial = ((1, 2, -1), (2, 1))
    padded = np.array([*initial[0], 0, 0, *initial[1], 0, 0, 0],
                      dtype=np.int8)
    for action, official in enumerate(ACTION_TO_OFFICIAL):
        external, _ = ACMove(action, padded, 5, [3, 2], cyclical=False)
        got = (tuple(external[:5][external[:5] != 0]),
               tuple(external[5:][external[5:] != 0]))
        assert got == core.apply_move(initial, official)


def test_all_upstream_terminal_variants_normalize():
    target = ((1,), (2,))
    for first in (1, -1, 2, -2):
        for second in (1, -1, 2, -2):
            if abs(first) == abs(second):
                continue
            state = ((first,), (second,))
            for move in finish_trivial_state(state):
                state = core.apply_move(state, move)
            assert state == target


def test_upstream_greedy_path_is_officially_verifiable():
    challenge = {
        "challenge_id": "ac-test",
        "move_spec_version": core.MOVE_SPEC_VERSION,
        "initial_relators": [[1, 2], [2]],
        "target_relators": [[1], [2]],
    }
    moves = run_search(challenge, UPSTREAM, "greedy", 100, 4)
    verdict = core.verify(challenge, moves, core.MOVE_SPEC_VERSION, {
        "max_path_length": 100,
        "max_total_relator_length": 100,
        "max_work": 10_000,
    })
    assert verdict["ok"]


def test_translate_rejects_out_of_range_action():
    challenge = {"initial_relators": [[1], [2]]}
    try:
        translate_path(challenge, [(-1, 2), (-1, 2)])
    except ValueError as exc:
        assert "malformed AC-Solver path" in str(exc)
    else:
        raise AssertionError("invalid action was accepted")

from verifier import core

from acc_search import official
from acc_search.search import SearchLimits
from acc_search.substitution import (
    _apply_path, greedy_substitution, substitution_successors)


VERIFY_LIMITS = {
    "max_path_length": 100_000,
    "max_total_relator_length": 10_000,
    "max_work": 5_000_000,
}


def test_every_substitution_has_an_exact_atomic_replay():
    state = ((1, 2), (2,))
    successors = list(substitution_successors(state))
    assert successors
    for next_state, moves in successors:
        assert _apply_path(state, moves) == next_state
        assert all(0 <= move < core.NUM_MOVES for move in moves)


def test_substitution_certificates_on_nontrivial_reachable_states():
    state = ((-1, 2, 2, 1, -2, -2, -2), (1, 2))
    for move in (6, 4, 2):
        state = core.apply_move(state, move)
    for next_state, moves in substitution_successors(state):
        assert _apply_path(state, moves) == next_state


def test_substitution_search_emits_officially_valid_path():
    challenge = {
        "challenge_id": "ac-ms-test",
        "move_spec_version": "ac-r2-v1",
        "initial_relators": [[1, 2], [2]],
        "target_relators": [[1], [2]],
    }
    result = greedy_substitution(
        challenge, SearchLimits(max_expanded=20, max_depth=4,
                                max_total_length=20))
    assert result.moves is not None
    assert official.verify(challenge, result.moves, VERIFY_LIMITS)["ok"]

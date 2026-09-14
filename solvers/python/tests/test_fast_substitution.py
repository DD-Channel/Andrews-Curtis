import pytest
import random

pytest.importorskip("numba")

from verifier import core

from acc_search import official
from acc_search.fast_substitution import (
    fast_canonical_state,
    fast_substitution_candidates,
    greedy_substitution_fast,
)
from acc_search.search import SearchLimits
from acc_search.ms import canonical_state
from acc_search.substitution import _substitution_candidates


def test_fast_candidates_equal_reference_on_reachable_states():
    state = ((-1, 2, 2, 1, -2, -2, -2), (1, 2))
    states = [state]
    for move in (6, 4, 2, 9, 3):
        state = core.apply_move(state, move)
        states.append(state)
    for state in states:
        assert fast_canonical_state(state) == canonical_state(state)
        assert list(fast_substitution_candidates(state)) == list(
            _substitution_candidates(state))


def test_fast_candidates_equal_reference_on_random_words():
    rng = random.Random(0xACC)
    letters = (-2, -1, 1, 2)
    for _ in range(100):
        state = tuple(tuple(rng.choice(letters)
                            for _ in range(rng.randrange(1, 13)))
                      for _ in range(2))
        assert fast_canonical_state(state) == canonical_state(state)
        assert list(fast_substitution_candidates(state)) == list(
            _substitution_candidates(state))


def test_fast_search_emits_officially_valid_path():
    challenge = {
        "challenge_id": "ac-fast-test",
        "move_spec_version": "ac-r2-v1",
        "initial_relators": [[1, 2], [2]],
        "target_relators": [[1], [2]],
    }
    result = greedy_substitution_fast(
        challenge, SearchLimits(max_expanded=20, max_depth=4,
                                max_total_length=20))
    assert result.moves is not None
    limits = {"max_path_length": 100_000,
              "max_total_relator_length": 10_000,
              "max_work": 5_000_000}
    assert official.verify(challenge, result.moves, limits)["ok"]

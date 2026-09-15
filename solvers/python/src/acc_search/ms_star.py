"""Closed-form compiler for the ``MS(n, y^-1 x y x^-1)`` family."""

from verifier import core

from .ms import canonical_state
from .ms1 import (
    CompiledRewrite,
    _normal_form_finish,
    _presentation,
    plan_rewrites,
)
from .search import SearchResult
from .substitution import _substitution
from .symmetry import replay, transport_certificate


def star_word(n):
    return (-2,) + (1,) * n + (2,) + (-1,) * n


def parameter_from_challenge(challenge):
    total_length = sum(len(relator)
                       for relator in challenge["initial_relators"])
    if total_length < 10 or (total_length - 8) % 2:
        return None
    return (total_length - 8) // 2


def _descriptor_sequence(n):
    """Closed form of the four-rule rewrite schedule for ``star_word(n)``."""
    yield False, True, 0, 2, 1
    for level in range(1, n):
        if level < 3:
            yield False, False, 0, 2 ** level + 1, 1
            for _ in range(2 ** level - 1):
                yield False, False, 0, 1, 1
        elif level == 3:
            yield True, True, 0, 2 * (n - level) + 1, 1
            yield True, False, 0, min(2, n - level), 1
            for _ in range(2 ** level - 2):
                yield True, False, 0, 2, 1
        else:
            yield True, False, 0, 2 * (n - level) + 3, 1
            yield True, False, 0, min(2, n - level), 1
            for _ in range(2 ** level - 2):
                yield True, False, 0, 2, 1


def compile_ms_star(challenge):
    n = parameter_from_challenge(challenge)
    if n is None:
        return SearchResult(None, "ms_star_parameter_not_recognized",
                            0, 0, 0, 0.0)
    if n >= 10:
        # The direct Theorem 3 -> Theorem 2 expansion is valid, but its
        # ac-r2-v1 replay exceeds the contest's 5,000,000 work ceiling at n=10.
        return SearchResult(None, "ms_star_official_work_bound",
                            0, 0, 0, 0.0)
    word = star_word(n)
    plan = plan_rewrites(word)
    reference_state = _presentation(word)
    state = reference_state
    moves = []
    for descriptor in _descriptor_sequence(n):
        state, edge = _substitution(state, *descriptor)
        moves.extend(edge)
    if canonical_state(state) != canonical_state(_presentation(plan.final)):
        return SearchResult(None, "ms_star_closed_form_mismatch",
                            0, 0, 0, 0.0)
    compiled = CompiledRewrite(plan, reference_state, state, tuple(moves))
    reference_moves = tuple(moves) + _normal_form_finish(compiled)
    assert replay(reference_state, reference_moves) == ((1,), (2,))
    initial = tuple(tuple(relator) for relator in challenge["initial_relators"])
    transported = transport_certificate(initial, reference_state,
                                        reference_moves)
    if transported is None:
        return SearchResult(None, "ms_star_symmetry_not_matched",
                            0, 0, 0, 0.0)
    return SearchResult(transported, "solved", 0, 0, 1, 0.0)

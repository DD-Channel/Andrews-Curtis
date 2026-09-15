"""Deterministic word-level rewrite plan from the proof for ``MS(1,w)``."""

from dataclasses import dataclass
import itertools

from verifier import core

from .ms import canonical_state, canonical_word, cyclic_reduce
from .search import SearchResult
from .substitution import _substitution
from .symmetry import (
    _target_suffix,
    orientation_path,
    replay,
    transport_certificate,
)


RULES = {
    (2, 1): (1, 2, 2),
    (-2, 1): (1, -2, -2),
    (-1, 2): (2, 2, -1),
    (-1, -2): (-2, -2, -1),
}
BS1_KEY = canonical_word((-1, 2, 1, -2, -2))


@dataclass(frozen=True)
class RewriteStep:
    position: int
    before: tuple[int, int]
    after: tuple[int, ...]


@dataclass(frozen=True)
class RewritePlan:
    initial: tuple[int, ...]
    final: tuple[int, ...]
    steps: tuple[RewriteStep, ...]


@dataclass(frozen=True)
class CompiledRewrite:
    plan: RewritePlan
    initial_state: tuple[tuple[int, ...], tuple[int, ...]]
    final_state: tuple[tuple[int, ...], tuple[int, ...]]
    moves: tuple[int, ...]


def normal_form_parameters(word):
    """Return ``(a,b)`` when ``word`` is exactly ``x^a y^b x^-a``."""
    word = tuple(word)
    left = 0
    while left < len(word) and word[left] == 1:
        left += 1
    middle = left
    while middle < len(word) and abs(word[middle]) == 2:
        middle += 1
    if any(letter != -1 for letter in word[middle:]):
        return None
    if len(word) - middle != left:
        return None
    y_block = word[left:middle]
    if y_block and any(letter != y_block[0] for letter in y_block):
        return None
    b = sum(1 if letter == 2 else -1 for letter in y_block)
    return left, b


def rewrite_sites(word):
    """Return positions at which one of the four proof rules applies."""
    return tuple(position for position in range(len(word) - 1)
                 if word[position:position + 2] in RULES)


def plan_rewrites(word, max_steps=100_000):
    """Bubble positive x left and negative x right, recording each rewrite."""
    initial = core.free_reduce(tuple(word))
    current = initial
    steps = []
    while True:
        sites = rewrite_sites(current)
        if sites:
            # Move the leftmost available positive x first.  Once none remain,
            # move the rightmost available negative x.  This is the directional
            # strategy used in the proof, rather than an arbitrary rewrite.
            positive = [position for position in sites
                        if current[position + 1] == 1]
            position = positive[0] if positive else sites[-1]
            pair = current[position:position + 2]
            replacement = RULES[pair]
            rewritten = core.free_reduce(
                current[:position] + replacement + current[position + 2:])
            steps.append(RewriteStep(position, pair, replacement))
            if len(steps) > max_steps:
                raise ValueError("MS(1,w) rewrite step limit exceeded")
            current = rewritten
        else:
            return RewritePlan(initial, current, tuple(steps))


def _presentation(word):
    relation = (-1, 2, 1, -2, -2)
    return relation, core.free_reduce((1,) + core.invert(word))


def _dihedral_words(word):
    for variant in (tuple(word), core.invert(tuple(word))):
        for offset in range(len(variant)):
            yield variant[offset:] + variant[:offset]


def recognize_words(challenge):
    """Recover possible ``w`` values from a symmetric MS(1,w) representative."""
    state = tuple(tuple(relator) for relator in challenge["initial_relators"])
    found = set()
    for swap in (False, True):
        for x_sign in (-1, 1):
            for y_sign in (-1, 1):
                transformed = tuple(tuple(
                    (1 if letter > 0 else -1)
                    * (x_sign if (3 - abs(letter) if swap else abs(letter)) == 1
                       else y_sign)
                    * (3 - abs(letter) if swap else abs(letter))
                    for letter in relator) for relator in state)
                for relation in (0, 1):
                    if canonical_word(transformed[relation]) != BS1_KEY:
                        continue
                    for first in _dihedral_words(transformed[relation]):
                        if first != (-1, 2, 1, -2, -2):
                            continue
                        for second in _dihedral_words(transformed[1 - relation]):
                            if not second or second[0] != 1:
                                continue
                            word = core.invert(second[1:])
                            if sum(1 if letter == 1 else -1 if letter == -1
                                   else 0 for letter in word) == 0:
                                found.add(word)
    return tuple(sorted(found, key=lambda word: (len(word), word)))


def _all_substitution_candidates(state):
    """Compute unrestricted products cheaply, before certificate expansion."""
    seen = set()
    for invert0, invert1 in itertools.product((False, True), repeat=2):
        word0 = core.invert(state[0]) if invert0 else state[0]
        word1 = core.invert(state[1]) if invert1 else state[1]
        for rotation0 in range(len(word0)):
            rotated0 = word0[rotation0:] + word0[:rotation0]
            for rotation1 in range(len(word1)):
                rotated1 = word1[rotation1:] + word1[:rotation1]
                product = cyclic_reduce(core.free_reduce(rotated0 + rotated1))
                for replace in (0, 1):
                    next_state = ((product, state[1]) if replace == 0
                                  else (state[0], product))
                    if next_state == state or next_state in seen:
                        continue
                    seen.add(next_state)
                    yield next_state, (invert0, invert1,
                                       rotation0, rotation1, replace)


def compile_rewrite_plan(word):
    """Compile every planned word rewrite into official atomic AC moves.

    Several exact cyclic orientations can represent the same planned word.
    They are retained between steps because a later local rewrite may only be
    a one-substitution transition from some of those orientations.
    """
    plan = plan_rewrites(word)
    initial_state = _presentation(plan.initial)
    frontier = {initial_state: ()}
    current_word = plan.initial
    for step in plan.steps:
        current_word = core.free_reduce(
            current_word[:step.position] + step.after
            + current_word[step.position + 2:])
        target_key = canonical_state(_presentation(current_word))
        following = {}
        for state, path in frontier.items():
            for next_state, descriptor in _all_substitution_candidates(state):
                if canonical_state(next_state) != target_key:
                    continue
                certified_state, edge = _substitution(state, *descriptor)
                assert certified_state == next_state
                candidate = path + edge
                previous = following.get(next_state)
                if previous is None or len(candidate) < len(previous):
                    following[next_state] = candidate
        if not following:
            raise AssertionError("planned MS(1,w) rewrite is not compilable")
        frontier = following
    final_state, moves = min(
        frontier.items(), key=lambda item: (len(item[1]), item[0]))
    state = initial_state
    for move in moves:
        state = core.apply_move(state, move)
    assert state == final_state
    assert canonical_state(final_state) == canonical_state(
        _presentation(plan.final))
    return CompiledRewrite(plan, initial_state, final_state, moves)


def compile_ms1(challenge, word=None):
    """Build and symmetry-transport a complete certificate for ``MS(1,w)``."""
    words = (word,) if word is not None else recognize_words(challenge)
    if not words:
        return SearchResult(None, "ms1_not_recognized", 0, 0, 0, 0.0)
    words = tuple(sorted(words, key=lambda candidate: (
        len(plan_rewrites(candidate).steps),
        len(plan_rewrites(candidate).final), candidate)))
    for candidate_word in words:
        result = _compile_ms1_word(challenge, candidate_word)
        if result.moves is not None:
            return result
    return result


def _normal_form_finish(compiled):
    """Trivialize the canonical ``x^a y^b x^-a`` endpoint explicitly."""
    parameters = normal_form_parameters(compiled.plan.final)
    assert parameters is not None
    _, b = parameters
    target_state = tuple(cyclic_reduce(relator)
                         for relator in _presentation(compiled.plan.final))
    alignment = orientation_path(compiled.final_state, target_state)
    assert alignment is not None
    state = replay(compiled.final_state, alignment)
    moves = list(alignment)

    # Cyclic reduction has already conjugated
    # x^(a+1) y^-b x^-a to x y^-b.
    exponent = -b
    desired = ((-2,), (1,) + ((2,) * exponent if exponent >= 0
                              else (-2,) * (-exponent)))

    # Two closed-form normal-closure substitutions replace the BS relator by
    # y^-1.  Their rotations depend only on the sign of the y exponent.
    first_descriptor = (False, False, 0,
                        1 if len(state[1]) > 1 else 0, 0)
    middle, first_edge = _substitution(state, *first_descriptor)
    second_descriptor = (False, True, 0, 1 if exponent > 0 else 0, 0)
    endpoint, second_edge = _substitution(middle, *second_descriptor)
    if canonical_state(endpoint) != canonical_state(desired):
        raise AssertionError("closed-form MS(1,w) finish did not match")
    endpoint_alignment = orientation_path(endpoint, desired)
    assert endpoint_alignment is not None
    moves.extend(first_edge + second_edge + endpoint_alignment)
    state = desired

    # With r0=y^-1, repeatedly multiply r1 by r0 or r0^-1.
    elimination_move = 4 if exponent >= 0 else 5
    elimination = (elimination_move,) * abs(exponent)
    moves.extend(elimination)
    state = replay(state, elimination)
    assert state == ((-2,), (1,))
    moves.append(0)
    state = core.apply_move(state, 0)
    suffix = _target_suffix(state)
    assert suffix is not None
    moves.extend(suffix)
    assert replay(state, suffix) == ((1,), (2,))
    return tuple(moves)


def _compile_ms1_word(challenge, word):
    compiled = compile_rewrite_plan(word)
    finish = _normal_form_finish(compiled)
    reference_moves = compiled.moves + finish
    assert replay(compiled.initial_state, reference_moves) == ((1,), (2,))
    initial = tuple(tuple(relator) for relator in challenge["initial_relators"])
    moves = transport_certificate(
        initial, compiled.initial_state, reference_moves)
    if moves is None:
        return SearchResult(None, "ms1_symmetry_not_matched",
                            0, 0, 0, 0.0)
    return SearchResult(moves, "solved", 0, 0, 1, 0.0)

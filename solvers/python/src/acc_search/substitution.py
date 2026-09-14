"""Certificate-producing greedy search over substitution supermoves.

The quotient key follows the cyclic/inversion/relator-order symmetries used by
GS-Sub, but every stored node is an actually reachable ordered presentation.
Each supermove is expanded immediately into frozen ``ac-r2-v1`` move IDs.
"""

import heapq
import itertools
import time

from verifier import core

from .ms import canonical_state, cyclic_reduce
from .search import SearchLimits, SearchResult


_CONJUGATION_MOVE = {
    (0, 1): 6, (0, -1): 7, (0, 2): 8, (0, -2): 9,
    (1, 1): 10, (1, -1): 11, (1, 2): 12, (1, -2): 13,
}


def _apply_path(state, moves):
    for move in moves:
        state = core.apply_move(state, move)
    return state


def _inverse_path(moves):
    return tuple(core.INVERSE_MOVE[move] for move in reversed(moves))


def _variant_path(state, relator, invert, rotation):
    """Produce official moves that invert then left-rotate one relator."""
    moves = []
    if invert:
        move = relator
        state = core.apply_move(state, move)
        moves.append(move)
    for _ in range(rotation):
        first = state[relator][0]
        move = _CONJUGATION_MOVE[(relator, -first)]
        state = core.apply_move(state, move)
        moves.append(move)
    return state, tuple(moves)


def _cyclic_reduce_path(state, relator):
    moves = []
    while (len(state[relator]) >= 2
           and state[relator][0] == -state[relator][-1]):
        move = _CONJUGATION_MOVE[(relator, -state[relator][0])]
        state = core.apply_move(state, move)
        moves.append(move)
    return state, tuple(moves)


def _normalize_state(state):
    """Cyclically reduce both relators using official conjugation moves."""
    moves = []
    for relator in (0, 1):
        state, reduction = _cyclic_reduce_path(state, relator)
        moves.extend(reduction)
    return state, tuple(moves)


def _substitution(state, invert0, invert1, rotation0, rotation1, replace):
    """Apply one substitution and return `(reachable_state, atomic_moves)`.

    Both relators are temporarily changed to the selected cyclic variants.
    Their product replaces ``replace``; the other relator is then restored.
    """
    working, path0 = _variant_path(state, 0, invert0, rotation0)
    working, path1 = _variant_path(working, 1, invert1, rotation1)
    moves = list(path0 + path1)
    left = working[0]

    if replace == 0:
        working = core.apply_move(working, 2)
        moves.append(2)
        restore = _inverse_path(path1)
    else:
        # r1*r0 followed by conjugation by r0 is r0*r1.
        working = core.apply_move(working, 4)
        moves.append(4)
        for letter in reversed(left):
            move = _CONJUGATION_MOVE[(1, letter)]
            working = core.apply_move(working, move)
            moves.append(move)
        restore = _inverse_path(path0)

    working = _apply_path(working, restore)
    moves.extend(restore)
    working, reduction = _cyclic_reduce_path(working, replace)
    moves.extend(reduction)
    return working, tuple(moves)


def _substitution_candidates(state):
    """Yield cheap `(state, descriptor)` candidates before certificate work."""
    seen = set()
    for invert0 in (False, True):
        word0 = core.invert(state[0]) if invert0 else state[0]
        for invert1 in (False, True):
            word1 = core.invert(state[1]) if invert1 else state[1]
            for rotation0 in range(len(word0)):
                rotated0 = word0[rotation0:] + word0[:rotation0]
                for rotation1 in range(len(word1)):
                    rotated1 = word1[rotation1:] + word1[:rotation1]
                    if rotated0[-1] != -rotated1[0]:
                        continue
                    product = cyclic_reduce(
                        core.free_reduce(rotated0 + rotated1))
                    for replace in (0, 1):
                        next_state = ((product, state[1]) if replace == 0
                                      else (state[0], product))
                        if next_state == state or next_state in seen:
                            continue
                        seen.add(next_state)
                        yield next_state, (invert0, invert1,
                                           rotation0, rotation1, replace)


def substitution_successors(state):
    """Yield distinct sound substitution successors and atomic certificates."""
    original = state
    state, prefix = _normalize_state(state)
    for expected, descriptor in _substitution_candidates(state):
        next_state, edge = _substitution(state, *descriptor)
        moves = prefix + edge
        # This assertion protects the certificate-producing seam.
        assert next_state == expected
        assert _apply_path(original, moves) == next_state
        yield next_state, moves


def _loose_target(state):
    return (len(state[0]) == len(state[1]) == 1
            and {abs(state[0][0]), abs(state[1][0])} == {1, 2})


def _finish_path(state):
    """Find the at-most-five-move suffix from a signed permutation to (x,y)."""
    target = ((1,), (2,))
    if state == target:
        return ()
    frontier = [(state, ())]
    visited = {state}
    for _ in range(5):
        following = []
        for current, path in frontier:
            for move in range(core.NUM_MOVES):
                next_state = core.apply_move(current, move)
                if next_state == target:
                    return path + (move,)
                if next_state not in visited:
                    visited.add(next_state)
                    following.append((next_state, path + (move,)))
        frontier = following
    raise AssertionError("loose target lacks published canonicalization suffix")


def _reconstruct(nodes, index):
    edges = []
    while nodes[index][1] is not None:
        _, parent, moves, _ = nodes[index]
        edges.append(moves)
        index = parent
    return tuple(move for edge in reversed(edges) for move in edge)


def greedy_substitution(challenge, limits=SearchLimits()):
    """Greedy best-first GS-Sub search with official certificate recovery."""
    if challenge["move_spec_version"] != core.MOVE_SPEC_VERSION:
        raise ValueError("MS substitution search currently supports AC only")
    started = time.monotonic()
    initial = tuple(tuple(word) for word in challenge["initial_relators"])
    initial, prefix = _normalize_state(initial)
    nodes = [(initial, None, None, 0)]
    visited = {canonical_state(initial)}
    serial = itertools.count()
    frontier = [((sum(map(len, initial)), 0), next(serial), 0)]
    expanded = generated = 0
    reason = "frontier_exhausted"

    while frontier:
        if expanded >= limits.max_expanded:
            reason = "node_budget"
            break
        if (limits.time_limit is not None
                and time.monotonic() - started >= limits.time_limit):
            reason = "time_budget"
            break
        _, _, node_index = heapq.heappop(frontier)
        state, _, _, depth = nodes[node_index]
        expanded += 1
        if _loose_target(state):
            path = (prefix + _reconstruct(nodes, node_index)
                    + _finish_path(state))
            return SearchResult(path, "solved", expanded, generated,
                                len(visited), time.monotonic() - started)
        if depth >= limits.max_depth:
            continue

        for next_state, descriptor in _substitution_candidates(state):
            generated += 1
            total_length = sum(map(len, next_state))
            if total_length > limits.max_total_length:
                continue
            key = canonical_state(next_state)
            if key in visited:
                continue
            certified_state, atomic_moves = _substitution(state, *descriptor)
            if certified_state != next_state:
                raise AssertionError("substitution certificate state mismatch")
            visited.add(key)
            child_index = len(nodes)
            child_depth = depth + 1
            nodes.append((next_state, node_index, atomic_moves, child_depth))
            heapq.heappush(frontier, (
                (total_length, child_depth), next(serial), child_index))

    return SearchResult(None, reason, expanded, generated, len(visited),
                        time.monotonic() - started)

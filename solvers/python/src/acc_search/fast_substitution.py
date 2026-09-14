"""Optional Numba acceleration for substitution candidate generation.

The returned states remain ordered, reachable presentations.  Canonical keys
are used only for visited-set equality, exactly as in the reference backend.
"""

import heapq
import itertools
import time

try:
    import numpy as np
    from numba import njit
except ImportError as exc:  # Keep the base solver dependency-free.
    raise ImportError(
        "fast substitution requires the 'fast' optional dependencies") from exc

from .search import SearchLimits, SearchResult
from .substitution import (
    _finish_path,
    _loose_target,
    _normalize_state,
    _reconstruct,
    _substitution,
)


@njit(cache=True)
def _inverse(word):
    result = np.empty(len(word), dtype=np.int8)
    for i in range(len(word)):
        result[i] = -word[len(word) - i - 1]
    return result


@njit(cache=True)
def _reduced_product(left, right):
    stack = np.empty(len(left) + len(right), dtype=np.int8)
    size = 0
    for source in (left, right):
        for letter in source:
            if size and stack[size - 1] == -letter:
                size -= 1
            else:
                stack[size] = letter
                size += 1
    start = 0
    end = size
    while end - start >= 2 and stack[start] == -stack[end - 1]:
        start += 1
        end -= 1
    return stack[start:end].copy()


@njit(cache=True)
def _rotate(word, amount):
    result = np.empty(len(word), dtype=np.int8)
    for i in range(len(word)):
        result[i] = word[(i + amount) % len(word)]
    return result


@njit(cache=True)
def _descriptors_and_products(word0, word1):
    """Return every reference-backend descriptor and its reduced product."""
    maximum = 8 * len(word0) * len(word1)
    descriptors = np.empty((maximum, 5), dtype=np.int32)
    products = np.zeros((maximum, len(word0) + len(word1)), dtype=np.int8)
    product_lengths = np.empty(maximum, dtype=np.int32)
    count = 0
    for invert0 in range(2):
        source0 = _inverse(word0) if invert0 else word0
        for invert1 in range(2):
            source1 = _inverse(word1) if invert1 else word1
            for rotation0 in range(len(source0)):
                rotated0 = _rotate(source0, rotation0)
                for rotation1 in range(len(source1)):
                    rotated1 = _rotate(source1, rotation1)
                    if rotated0[-1] != -rotated1[0]:
                        continue
                    product = _reduced_product(rotated0, rotated1)
                    for replace in range(2):
                        descriptors[count] = (invert0, invert1, rotation0,
                                              rotation1, replace)
                        products[count, :len(product)] = product
                        product_lengths[count] = len(product)
                        count += 1
    return (descriptors[:count], products[:count],
            product_lengths[:count])


@njit(cache=True)
def _rotation_less(word, left, right):
    for offset in range(len(word)):
        a = word[(left + offset) % len(word)]
        b = word[(right + offset) % len(word)]
        if a != b:
            return a < b
    return False


@njit(cache=True)
def _minimal_rotation(word):
    best = 0
    for candidate in range(1, len(word)):
        if _rotation_less(word, candidate, best):
            best = candidate
    return _rotate(word, best)


@njit(cache=True)
def _array_less(left, right):
    for i in range(min(len(left), len(right))):
        if left[i] != right[i]:
            return left[i] < right[i]
    return len(left) < len(right)


@njit(cache=True)
def _canonical_word(word):
    word = _reduced_product(word, np.empty(0, dtype=np.int8))
    if len(word) == 0:
        return word
    direct = _minimal_rotation(word)
    inverse = _minimal_rotation(_inverse(word))
    return direct if _array_less(direct, inverse) else inverse


def fast_canonical_state(state):
    """Return the same canonical tuple as ``ms.canonical_state``."""
    left = _canonical_word(np.asarray(state[0], dtype=np.int8))
    right = _canonical_word(np.asarray(state[1], dtype=np.int8))
    words = (tuple(int(x) for x in left), tuple(int(x) for x in right))
    return tuple(sorted(words, key=lambda word: (len(word), word)))


def fast_substitution_candidates(state):
    """Yield the same distinct candidates as the pure-Python reference."""
    word0 = np.asarray(state[0], dtype=np.int8)
    word1 = np.asarray(state[1], dtype=np.int8)
    descriptors, products, lengths = _descriptors_and_products(word0, word1)
    seen = set()
    for descriptor, product, length in zip(descriptors, products, lengths):
        replace = int(descriptor[4])
        reduced = tuple(int(x) for x in product[:length])
        next_state = ((reduced, state[1]) if replace == 0
                      else (state[0], reduced))
        if next_state == state or next_state in seen:
            continue
        seen.add(next_state)
        yield next_state, tuple(int(x) for x in descriptor)


def greedy_substitution_fast(challenge, limits=SearchLimits()):
    """GS-Sub using Numba candidates and the trusted certificate seam."""
    from verifier import core
    if challenge["move_spec_version"] != core.MOVE_SPEC_VERSION:
        raise ValueError("fast substitution search currently supports AC only")
    started = time.monotonic()
    initial = tuple(tuple(word) for word in challenge["initial_relators"])
    initial, prefix = _normalize_state(initial)
    nodes = [(initial, None, None, 0)]
    visited = {fast_canonical_state(initial)}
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
            path = prefix + _reconstruct(nodes, node_index) + _finish_path(state)
            return SearchResult(path, "solved", expanded, generated,
                                len(visited), time.monotonic() - started)
        if depth >= limits.max_depth:
            continue

        for next_state, descriptor in fast_substitution_candidates(state):
            generated += 1
            total_length = sum(map(len, next_state))
            if total_length > limits.max_total_length:
                continue
            key = fast_canonical_state(next_state)
            if key in visited:
                continue
            certified_state, atomic_moves = _substitution(state, *descriptor)
            if certified_state != next_state:
                raise AssertionError("fast substitution certificate mismatch")
            visited.add(key)
            child_index = len(nodes)
            child_depth = depth + 1
            nodes.append((next_state, node_index, atomic_moves, child_depth))
            heapq.heappush(frontier, (
                (total_length, child_depth), next(serial), child_index))

    return SearchResult(None, reason, expanded, generated, len(visited),
                        time.monotonic() - started)

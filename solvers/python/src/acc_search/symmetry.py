"""Transport rank-2 AC certificates across presentation symmetries."""

from collections import deque
from functools import lru_cache

from verifier import core

from .search import SearchLimits, bidirectional_layered_breadth_first


TARGET = ((1,), (2,))


def image_letter(letter, swap, x_sign, y_sign):
    generator = 3 - abs(letter) if swap else abs(letter)
    image_sign = x_sign if generator == 1 else y_sign
    return (1 if letter > 0 else -1) * image_sign * generator


def image_state(state, swap, x_sign, y_sign, relator_swap):
    image = tuple(tuple(image_letter(letter, swap, x_sign, y_sign)
                        for letter in word) for word in state)
    return image[::-1] if relator_swap else image


def map_move(move, swap, x_sign, y_sign, relator_swap):
    row = dict(core.MOVE_TABLE[move])
    if "relator" in row and relator_swap:
        row["relator"] = 1 - row["relator"]
    if "other" in row and relator_swap:
        row["other"] = 1 - row["other"]
    if "conjugator" in row:
        row["conjugator"] = image_letter(
            row["conjugator"], swap, x_sign, y_sign)
    for candidate in core.MOVE_TABLE:
        if all(candidate.get(key) == value for key, value in row.items()
               if key not in ("id", "inverse")):
            return candidate["id"]
    raise AssertionError("signed symmetry did not preserve the move table")


def orientation_path(start, target):
    """Align per-relator cyclic rotations/inversions without length growth."""
    state = start
    path = ()
    for relator, allowed in (
            (0, (0, 6, 7, 8, 9)),
            (1, (1, 10, 11, 12, 13))):
        if state[relator] == target[relator]:
            continue
        frontier = deque([(state, ())])
        visited = {state[relator]}
        word_length = len(state[relator])
        match = None
        while frontier and match is None:
            current, local_path = frontier.popleft()
            for move in allowed:
                next_state = core.apply_move(current, move)
                next_word = next_state[relator]
                if len(next_word) > word_length or next_word in visited:
                    continue
                next_path = local_path + (move,)
                if next_word == target[relator]:
                    match = next_state, next_path
                    break
                visited.add(next_word)
                frontier.append((next_state, next_path))
        if match is None:
            return None
        state, local_path = match
        path += local_path
    return path if state == target else None


def replay(state, moves):
    for move in moves:
        state = core.apply_move(state, move)
    return state


@lru_cache(maxsize=16)
def _target_suffix(endpoint):
    target_challenge = {
        "move_spec_version": core.MOVE_SPEC_VERSION,
        "initial_relators": endpoint,
        "target_relators": TARGET,
    }
    return bidirectional_layered_breadth_first(
        target_challenge,
        SearchLimits(max_expanded=20_000, max_depth=12,
                     max_total_length=16)).moves


def transport_certificate(initial, reference_state, reference_moves):
    """Return the shortest compiled route over all signed rank-2 symmetries."""
    best = None
    for swap in (False, True):
        for x_sign in (-1, 1):
            for y_sign in (-1, 1):
                for relator_swap in (False, True):
                    base = image_state(reference_state, swap, x_sign, y_sign,
                                       relator_swap)
                    prefix = orientation_path(initial, base)
                    if prefix is None:
                        continue
                    body = tuple(map_move(move, swap, x_sign, y_sign,
                                          relator_swap)
                                 for move in reference_moves)
                    endpoint = replay(initial, prefix + body)
                    suffix = _target_suffix(endpoint)
                    if suffix is None:
                        continue
                    candidate = prefix + body + suffix
                    if best is None or len(candidate) < len(best):
                        best = candidate
    return best

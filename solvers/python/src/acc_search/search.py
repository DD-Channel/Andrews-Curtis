"""Bounded greedy best-first search for quick instance coverage."""

from dataclasses import dataclass
import heapq
import itertools
import time

from . import official


@dataclass(frozen=True)
class SearchLimits:
    max_expanded: int = 50_000
    max_depth: int = 80
    max_total_length: int = 256
    time_limit: float | None = None


@dataclass(frozen=True)
class SearchResult:
    moves: tuple[int, ...] | None
    reason: str
    expanded: int
    generated: int
    visited: int
    elapsed: float


def _score(state, depth):
    lengths = tuple(len(word) for word in state)
    return sum(lengths), max(lengths, default=0), depth


def _reconstruct(nodes, index):
    moves = []
    while nodes[index][1] is not None:
        _, parent, move, _ = nodes[index]
        moves.append(move)
        index = parent
    moves.reverse()
    return tuple(moves)


def greedy_best_first(challenge, limits=SearchLimits(), *, direct_stable=False):
    """Search one challenge, prioritizing short intermediate presentations.

    The search is deliberately incomplete when any budget is finite.  A state
    is closed on first discovery; this favors coverage and bounded memory over
    path optimality.
    """
    started = time.monotonic()
    initial = official.initial_state(challenge)
    move_count, target, apply_move, inverse_moves, finish = official.search_spec(
        challenge, direct_stable=direct_stable)
    if initial == target:
        return SearchResult(finish, "solved", 0, 0, 1, 0.0)

    # Node rows: state, parent index, incoming move, depth.
    nodes = [(initial, None, None, 0)]
    visited = {initial}
    serial = itertools.count()
    frontier = [(_score(initial, 0), next(serial), 0)]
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
        state, _, incoming, depth = nodes[node_index]
        expanded += 1
        if depth >= limits.max_depth:
            continue

        for move in range(move_count):
            if incoming is not None and inverse_moves[move] == incoming:
                continue
            next_state = apply_move(state, move)
            if next_state is None:
                continue
            generated += 1
            if sum(map(len, next_state)) > limits.max_total_length:
                continue
            if next_state in visited:
                continue
            visited.add(next_state)
            child_index = len(nodes)
            child_depth = depth + 1
            nodes.append((next_state, node_index, move, child_depth))
            if next_state == target:
                path = _reconstruct(nodes, child_index) + finish
                return SearchResult(path, "solved", expanded, generated,
                                    len(visited), time.monotonic() - started)
            heapq.heappush(frontier, (
                _score(next_state, child_depth), next(serial), child_index))

    return SearchResult(None, reason, expanded, generated, len(visited),
                        time.monotonic() - started)

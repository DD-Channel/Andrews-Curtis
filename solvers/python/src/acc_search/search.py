"""Bounded exact-state searches for ACC instances."""

from collections import deque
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


def _reconstruct_to_root(nodes, index, inverse_moves):
    """Reconstruct moves from a backward-tree node toward its root."""
    moves = []
    while nodes[index][1] is not None:
        _, parent, move, _ = nodes[index]
        moves.append(inverse_moves[move])
        index = parent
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


def layered_breadth_first(challenge, limits=SearchLimits(), *,
                          direct_stable=False):
    """Search exact states in nondecreasing official-move depth.

    First discovery is shortest because the FIFO frontier is strictly layered.
    Immediate inverse moves and no-op transitions are omitted; neither can
    occur in a shortest path. ``depth_exhausted`` proves absence of a path at
    or below ``max_depth`` only when no state was removed by the configured
    total-length bound. Other finite-budget reasons are explicitly incomplete.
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
    frontier = deque([0])
    expanded = generated = 0
    length_pruned = False

    while frontier:
        if expanded >= limits.max_expanded:
            return SearchResult(None, "node_budget", expanded, generated,
                                len(visited), time.monotonic() - started)
        if (limits.time_limit is not None
                and time.monotonic() - started >= limits.time_limit):
            return SearchResult(None, "time_budget", expanded, generated,
                                len(visited), time.monotonic() - started)

        node_index = frontier.popleft()
        state, _, incoming, depth = nodes[node_index]
        expanded += 1
        if depth >= limits.max_depth:
            continue

        for move in range(move_count):
            if incoming is not None and inverse_moves[move] == incoming:
                continue
            next_state = apply_move(state, move)
            if next_state is None or next_state == state:
                continue
            generated += 1
            if sum(map(len, next_state)) > limits.max_total_length:
                length_pruned = True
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
            frontier.append(child_index)

    reason = "length_bound" if length_pruned else "depth_exhausted"
    return SearchResult(None, reason, expanded, generated, len(visited),
                        time.monotonic() - started)


def bidirectional_layered_breadth_first(challenge, limits=SearchLimits(), *,
                                        direct_stable=False):
    """Meet exact forward/backward BFS layers within a total depth bound.

    A whole layer is completed before an intersection is accepted. This makes
    the returned path shortest in the selected official-move search graph.
    The smaller live frontier is expanded, while the sum of the two completed
    radii supplies the lower bound needed for shortest-path termination.
    """
    started = time.monotonic()
    initial = official.initial_state(challenge)
    move_count, target, apply_move, inverse_moves, finish = official.search_spec(
        challenge, direct_stable=direct_stable)
    search_depth = limits.max_depth - len(finish)
    if initial == target:
        if search_depth < 0:
            return SearchResult(None, "depth_exhausted", 0, 0, 1, 0.0)
        return SearchResult(finish, "solved", 0, 0, 1, 0.0)
    if search_depth < 0:
        return SearchResult(None, "depth_exhausted", 0, 0, 2, 0.0)

    # Rows are state, parent index, move from parent, depth from tree root.
    forward_nodes = [(initial, None, None, 0)]
    backward_nodes = [(target, None, None, 0)]
    forward_seen = {initial: 0}
    backward_seen = {target: 0}
    forward_layer = [0]
    backward_layer = [0]
    forward_depth = backward_depth = 0
    expanded = generated = 0
    length_pruned = False

    def expand_layer(nodes, seen, layer, other_seen, expanding_forward):
        nonlocal expanded, generated, length_pruned
        following = []
        intersections = []
        for node_index in layer:
            if expanded >= limits.max_expanded:
                return None, None, "node_budget"
            if (limits.time_limit is not None
                    and time.monotonic() - started >= limits.time_limit):
                return None, None, "time_budget"
            state, _, incoming, depth = nodes[node_index]
            expanded += 1
            for move in range(move_count):
                if incoming is not None and inverse_moves[move] == incoming:
                    continue
                next_state = apply_move(state, move)
                if next_state is None or next_state == state:
                    continue
                generated += 1
                if sum(map(len, next_state)) > limits.max_total_length:
                    length_pruned = True
                    continue
                if next_state in seen:
                    continue
                child_index = len(nodes)
                nodes.append((next_state, node_index, move, depth + 1))
                seen[next_state] = child_index
                following.append(child_index)
                other_index = other_seen.get(next_state)
                if other_index is not None:
                    if expanding_forward:
                        intersections.append((child_index, other_index))
                    else:
                        intersections.append((other_index, child_index))
        if intersections:
            intersections.sort(key=lambda pair: (
                forward_nodes[pair[0]][3] + backward_nodes[pair[1]][3],
                pair))
            return following, intersections[0], None
        return following, None, None

    while forward_depth + backward_depth < search_depth:
        if not forward_layer and not backward_layer:
            break
        expand_forward = (not backward_layer or
                          (bool(forward_layer)
                           and len(forward_layer) <= len(backward_layer)))
        if expand_forward:
            following, intersection, reason = expand_layer(
                forward_nodes, forward_seen, forward_layer, backward_seen,
                True)
            if reason:
                return SearchResult(None, reason, expanded, generated,
                                    len(forward_seen) + len(backward_seen),
                                    time.monotonic() - started)
            forward_layer = following
            forward_depth += 1
        else:
            following, intersection, reason = expand_layer(
                backward_nodes, backward_seen, backward_layer, forward_seen,
                False)
            if reason:
                return SearchResult(None, reason, expanded, generated,
                                    len(forward_seen) + len(backward_seen),
                                    time.monotonic() - started)
            backward_layer = following
            backward_depth += 1
        if intersection is not None:
            forward_index, backward_index = intersection
            path = (_reconstruct(forward_nodes, forward_index)
                    + _reconstruct_to_root(
                        backward_nodes, backward_index, inverse_moves)
                    + finish)
            return SearchResult(path, "solved", expanded, generated,
                                len(forward_seen) + len(backward_seen) - 1,
                                time.monotonic() - started)

    reason = "length_bound" if length_pruned else "depth_exhausted"
    return SearchResult(None, reason, expanded, generated,
                        len(forward_seen) + len(backward_seen),
                        time.monotonic() - started)

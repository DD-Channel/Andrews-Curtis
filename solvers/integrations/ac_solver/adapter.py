"""Compatibility layer from shehper/AC-Solver to the SAIR AC move spec."""

from collections import deque
import importlib.util
from pathlib import Path
import sys
import types

from verifier import core


# Upstream actions 0..11 expressed as official ac-r2-v1 move IDs.
ACTION_TO_OFFICIAL = (4, 3, 5, 2, 11, 9, 13, 6, 10, 8, 12, 7)


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise ImportError("cannot load %s from %s" % (name, path))
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    previous = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        spec.loader.exec_module(module)
    finally:
        sys.dont_write_bytecode = previous
    return module


def load_search(upstream, algorithm):
    """Load only the upstream classical-search modules, bypassing RL extras."""
    upstream = Path(upstream)
    root = upstream / "ac_solver"
    if not (root / "envs" / "ac_moves.py").is_file():
        raise FileNotFoundError("AC-Solver source not found at %s" % upstream)
    for name, directory in (("ac_solver", root),
                            ("ac_solver.envs", root / "envs"),
                            ("ac_solver.search", root / "search")):
        package = types.ModuleType(name)
        package.__path__ = [str(directory)]
        sys.modules[name] = package
    _load("ac_solver.envs.utils", root / "envs" / "utils.py")
    _load("ac_solver.envs.ac_moves", root / "envs" / "ac_moves.py")
    if algorithm == "greedy":
        module = _load("ac_solver.search.greedy", root / "search" / "greedy.py")
        return module.greedy_search
    raise ValueError("unknown AC-Solver algorithm: %s" % algorithm)


def padded_presentation(challenge, max_relator_length):
    words = challenge["initial_relators"]
    required = max(map(len, words))
    if max_relator_length < required:
        raise ValueError("max relator length %d is below initial length %d"
                         % (max_relator_length, required))
    return (words[0] + [0] * (max_relator_length - len(words[0]))
            + words[1] + [0] * (max_relator_length - len(words[1])))


def finish_trivial_state(state):
    """Return a short official path from an upstream trivial state to (x,y)."""
    target = ((1,), (2,))
    if state == target:
        return []
    if (len(state[0]) != 1 or len(state[1]) != 1
            or sorted(map(abs, (state[0][0], state[1][0]))) != [1, 2]):
        raise ValueError("AC-Solver reported a non-trivial terminal state: %r"
                         % (state,))
    queue = deque([(state, [])])
    seen = {state}
    while queue:
        current, path = queue.popleft()
        for move in range(core.NUM_MOVES):
            successor = core.apply_move(current, move)
            if successor == target:
                return path + [move]
            if successor not in seen and sum(map(len, successor)) <= 4:
                seen.add(successor)
                queue.append((successor, path + [move]))
    raise RuntimeError("cannot normalize trivial terminal state")


def translate_path(challenge, upstream_path):
    """Translate a successful upstream path and normalize its terminal state."""
    actions = [entry[0] for entry in upstream_path]
    if actions and actions[0] == -1:
        actions = actions[1:]
    if any(type(action) is not int or not 0 <= action < 12
           for action in actions):
        raise ValueError("malformed AC-Solver path: %r" % (upstream_path,))
    moves = [ACTION_TO_OFFICIAL[action] for action in actions]
    state = tuple(tuple(word) for word in challenge["initial_relators"])
    for move in moves:
        state = core.apply_move(state, move)
    return moves + finish_trivial_state(state)


def run_search(challenge, upstream, algorithm, max_nodes,
               max_relator_length):
    search = load_search(upstream, algorithm)
    presentation = padded_presentation(challenge, max_relator_length)
    solved, path = search(
        presentation=presentation,
        max_nodes_to_explore=max_nodes,
        verbose=False,
        cyclically_reduce_after_moves=False,
    )
    return translate_path(challenge, path) if solved else None

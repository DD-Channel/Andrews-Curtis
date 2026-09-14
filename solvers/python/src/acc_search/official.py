"""Small adapter around the official reference verifier."""

from verifier import core, specs, stable_core

AC_TARGET = ((1,), (2,))
STABLE_TARGET = ()
STABLE_FINISH = (16, 15)


def initial_state(challenge):
    return tuple(tuple(word) for word in challenge["initial_relators"])


def search_spec(challenge, direct_stable=False):
    """Return `(move_count, target, apply, inverse_moves, finish)`.

    Stable challenges normally reuse rank-2 AC search and receive the fixed
    two-move destabilization suffix.  Direct Stable search is available for
    experiments that genuinely need stabilization.
    """
    version = challenge["move_spec_version"]
    if version == core.MOVE_SPEC_VERSION:
        return core.NUM_MOVES, AC_TARGET, core.apply_move, core.INVERSE_MOVE, ()
    if version != stable_core.MOVE_SPEC_VERSION:
        raise ValueError("unsupported move specification: %r" % version)
    if not direct_stable:
        return (core.NUM_MOVES, AC_TARGET, core.apply_move,
                core.INVERSE_MOVE, STABLE_FINISH)

    def apply_stable(state, move):
        next_state, reason = stable_core.apply_move(state, move)
        return None if reason is not None else next_state

    return (stable_core.NUM_MOVES, STABLE_TARGET, apply_stable,
            stable_core.INVERSE_MOVE, ())


def verify(challenge, moves, limits):
    return specs.verify_challenge(
        challenge, list(moves), challenge["move_spec_version"], limits)

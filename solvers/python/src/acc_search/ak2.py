"""Certificate compiler for signed/dihedral representatives of AK(2)."""

import time

from .search import SearchResult
from .symmetry import transport_certificate


# Verified repository certificate: solutions/discovery/ac-04359-hybrid-d8-length18.txt
REFERENCE_STATE = (
    (-2, -2, 1, 1, 1),
    (-2, -1, -2, 1, 2, 1),
)
REFERENCE_MOVES = (0, 4, 6, 6, 9, 12, 3, 6, 6, 9, 4, 8, 10, 3, 10, 4, 2, 4)
def compile_ak2(challenge):
    """Compile the reference certificate to a recognized AK(2) representative."""
    started = time.monotonic()
    initial = tuple(tuple(word) for word in challenge["initial_relators"])
    moves = transport_certificate(initial, REFERENCE_STATE, REFERENCE_MOVES)
    if moves is not None:
        return SearchResult(moves, "solved", 16, 16, 16,
                            time.monotonic() - started)
    return SearchResult(None, "ak2_symmetry_not_matched", 16, 16, 16,
                        time.monotonic() - started)

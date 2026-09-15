"""Finite certificate catalogue for non-family presentations of length <= 12."""

from .search import SearchResult


# These paths were independently replayed by the official verifier.  AK(2)
# and Miller--Schupp overlaps are handled by their more specific compilers.
CERTIFICATES = {
    ((-2, -1, -1, -2, 1), (-2, -2, -2, -1, 2, 2, 1)):
        (0, 12, 9, 2, 0, 9, 2, 0, 6, 2, 5, 11, 3, 13, 10, 12, 4, 3,
         9, 7, 4, 3, 6, 8, 2, 8, 5, 0, 2, 2, 5),
    ((-2, -2, 1, 2, 1), (-2, -2, -1, 2, 1, 2, -1)):
        (6, 4, 12, 2, 6, 12, 5, 7, 2, 4, 4, 3, 1),
    ((-2, -1), (-2, -2, -1, -1, 2, 2, 1)):
        (7, 4, 1, 12, 12, 2, 5, 5),
}


def lookup_short_certificate(challenge):
    state = tuple(tuple(word) for word in challenge["initial_relators"])
    moves = CERTIFICATES.get(state)
    if moves is None:
        return SearchResult(None, "short_certificate_not_catalogued",
                            0, 0, 0, 0.0)
    return SearchResult(moves, "solved", 0, 0, 1, 0.0)

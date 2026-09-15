"""Category-aware solvers for presentations covered by AC theorems.

The theorem labels say that a path exists.  The search result says whether this
program produced a concrete path within its finite budget.  Keeping those two
claims separate is the central contract of this module.
"""

from dataclasses import dataclass

from .search import (
    SearchLimits,
    SearchResult,
    bidirectional_layered_breadth_first,
)
from .substitution import greedy_substitution


LENGTH_AT_MOST_12 = "length-at-most-12"
AK2 = "ak(2)"
MS1 = "ms(1,w)-all-w"
MS_W_STAR = "ms(n,w-star)-all-n"
MS2_WK = "ms(2,w-k)-all-k"

# Specific subfamilies precede their overlapping general families.
CATEGORY_PRIORITY = (AK2, MS2_WK, MS_W_STAR, MS1, LENGTH_AT_MOST_12)
KNOWN_CATEGORIES = frozenset(CATEGORY_PRIORITY)


@dataclass(frozen=True)
class LiteratureAttempt:
    theorem_reasons: tuple[str, ...]
    category: str
    backend: str
    search: SearchResult


def parse_reasons(value):
    """Parse the semicolon-separated ``proof_reasons`` CSV field."""
    return tuple(part for part in value.split(";") if part)


def primary_category(reasons):
    """Choose one deterministic solver while retaining all theorem labels."""
    reason_set = set(reasons)
    for category in CATEGORY_PRIORITY:
        if category in reason_set:
            return category
    raise ValueError("no supported AC-trivial theorem category")


def solve_literature(challenge, proof_reasons, limits=SearchLimits()):
    """Run the backend assigned to one theorem-covered presentation.

    Miller--Schupp theorem families use substitution supermoves.  The finite
    length and AK(2) classes currently use exact-state bidirectional BFS.  A
    failed bounded search never weakens the cited existence theorem.
    """
    reasons = tuple(proof_reasons)
    category = primary_category(reasons)
    if category in (MS1, MS_W_STAR, MS2_WK):
        backend = "substitution"
        result = greedy_substitution(challenge, limits)
    else:
        backend = "bidirectional-bfs"
        result = bidirectional_layered_breadth_first(challenge, limits)
    return LiteratureAttempt(reasons, category, backend, result)

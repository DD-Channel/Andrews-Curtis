"""Category-aware solvers for presentations covered by AC theorems.

The theorem labels say that a path exists.  The search result says whether this
program produced a concrete path within its finite budget.  Keeping those two
claims separate is the central contract of this module.
"""

from dataclasses import dataclass

from .ak2 import compile_ak2
from .ms1 import compile_ms1
from .ms_star import compile_ms_star
from .search import (
    SearchLimits,
    SearchResult,
    bidirectional_layered_breadth_first,
)
from .short import lookup_short_certificate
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
    short_result = (lookup_short_certificate(challenge)
                    if LENGTH_AT_MOST_12 in reasons else None)
    if short_result is not None and short_result.moves is not None:
        backend = "short-certificate-catalogue"
        result = short_result
    elif category == AK2:
        backend = "ak2-symmetry-template"
        result = compile_ak2(challenge)
        if result.moves is None:
            backend += "+bidirectional-bfs"
            result = bidirectional_layered_breadth_first(challenge, limits)
    elif category in (MS1, MS_W_STAR, MS2_WK):
        if category == MS1:
            backend = "ms1-constructive-template"
            result = compile_ms1(challenge)
            if result.moves is None:
                backend += "+substitution"
                result = greedy_substitution(challenge, limits)
        elif category == MS_W_STAR:
            backend = "ms-star-closed-form-template"
            result = compile_ms_star(challenge)
            if result.moves is None:
                backend += "+substitution"
                result = greedy_substitution(challenge, limits)
        else:
            backend = "substitution"
            result = greedy_substitution(challenge, limits)
    else:
        backend = "short-certificate-catalogue"
        result = lookup_short_certificate(challenge)
        if result.moves is None:
            backend += "+bidirectional-bfs"
            result = bidirectional_layered_breadth_first(challenge, limits)
    return LiteratureAttempt(reasons, category, backend, result)

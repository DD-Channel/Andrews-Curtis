from acc_search.literature import (
    AK2,
    LENGTH_AT_MOST_12,
    MS1,
    MS2_WK,
    primary_category,
    solve_literature,
)
from acc_search.search import SearchLimits


def _easy_challenge():
    return {
        "challenge_id": "ac-test",
        "move_spec_version": "ac-r2-v1",
        "initial_relators": [[1, 2], [2]],
        "target_relators": [[1], [2]],
    }


def test_specific_overlapping_category_has_priority():
    assert primary_category((LENGTH_AT_MOST_12, AK2)) == AK2
    assert primary_category((MS1, MS2_WK)) == MS2_WK


def test_short_category_uses_exact_search_and_finds_certificate():
    attempt = solve_literature(
        _easy_challenge(), (LENGTH_AT_MOST_12,),
        SearchLimits(max_expanded=20, max_depth=2,
                     max_total_length=20))
    assert attempt.backend == "bidirectional-bfs"
    assert attempt.search.moves == (3,)


def test_ms_category_uses_substitution_search():
    attempt = solve_literature(
        _easy_challenge(), (MS1,),
        SearchLimits(max_expanded=20, max_depth=2,
                     max_total_length=20))
    assert attempt.backend == "substitution"
    assert attempt.search.moves is not None

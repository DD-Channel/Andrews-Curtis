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


def test_ak2_template_compiles_all_corpus_representatives():
    representatives = (
        [[-2, -2, 1, 1, 1], [-2, -1, -2, 1, 2, 1]],
        [[-2, -2, -2, -1, -1], [-2, -1, 2, -1, -2, 1]],
        [[-2, -2, -2, 1, 1], [-2, -1, -2, 1, 2, 1]],
    )
    from verifier import core
    for relators in representatives:
        challenge = {
            "challenge_id": "ak2-test",
            "move_spec_version": "ac-r2-v1",
            "initial_relators": relators,
            "target_relators": [[1], [2]],
        }
        attempt = solve_literature(challenge, (AK2,), SearchLimits())
        assert attempt.backend == "ak2-symmetry-template"
        state = tuple(tuple(word) for word in relators)
        for move in attempt.search.moves:
            state = core.apply_move(state, move)
        assert state == ((1,), (2,))


def test_uncatalogued_short_category_falls_back_to_exact_search():
    attempt = solve_literature(
        _easy_challenge(), (LENGTH_AT_MOST_12,),
        SearchLimits(max_expanded=20, max_depth=2,
                     max_total_length=20))
    assert attempt.backend.endswith("+bidirectional-bfs")
    assert attempt.search.moves == (3,)


def test_short_catalogue_replays_both_nonfamily_corpus_certificates():
    from verifier import core
    representatives = (
        (((-2, -1, -1, -2, 1), (-2, -2, -2, -1, 2, 2, 1)),
         (LENGTH_AT_MOST_12, MS2_WK)),
        (((-2, -2, 1, 2, 1), (-2, -2, -1, 2, 1, 2, -1)),
         (LENGTH_AT_MOST_12,)),
        (((-2, -1), (-2, -2, -1, -1, 2, 2, 1)),
         (LENGTH_AT_MOST_12,)),
    )
    for state, reasons in representatives:
        challenge = {"move_spec_version": "ac-r2-v1",
                     "initial_relators": state,
                     "target_relators": [[1], [2]]}
        attempt = solve_literature(
            challenge, reasons, SearchLimits(max_expanded=0))
        assert attempt.backend == "short-certificate-catalogue"
        for move in attempt.search.moves:
            state = core.apply_move(state, move)
        assert state == ((1,), (2,))


def test_ms_category_uses_substitution_search():
    attempt = solve_literature(
        _easy_challenge(), (MS1,),
        SearchLimits(max_expanded=20, max_depth=2,
                     max_total_length=20))
    assert attempt.backend == "ms1-constructive-template+substitution"
    assert attempt.search.moves is not None

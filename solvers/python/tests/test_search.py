from acc_search import official
from acc_search.search import SearchLimits, greedy_best_first


LIMITS = {
    "max_path_length": 100_000,
    "max_total_relator_length": 10_000,
    "max_work": 5_000_000,
}


def challenge(challenge_id="ac-test", version="ac-r2-v1", target=None):
    return {
        "challenge_id": challenge_id,
        "move_spec_version": version,
        "initial_relators": [[1, 2], [2]],
        "target_relators": [[1], [2]] if target is None else target,
    }


def test_greedy_finds_one_move_ac_solution():
    item = challenge()
    result = greedy_best_first(item, SearchLimits(max_expanded=20, max_depth=3))
    assert result.moves == (3,)
    assert official.verify(item, result.moves, LIMITS)["ok"]


def test_stable_reuses_ac_path_and_appends_destabilizations():
    item = challenge("sac-test", "sac-r8-v1", [])
    result = greedy_best_first(item, SearchLimits(max_expanded=20, max_depth=3))
    assert result.moves == (3, 16, 15)
    assert official.verify(item, result.moves, LIMITS)["ok"]


def test_node_budget_is_reported_as_incomplete():
    item = challenge()
    result = greedy_best_first(item, SearchLimits(max_expanded=0))
    assert result.moves is None
    assert result.reason == "node_budget"

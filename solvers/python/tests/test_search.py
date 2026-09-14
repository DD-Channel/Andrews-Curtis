from acc_search import official
from acc_search.search import (
    SearchLimits,
    bidirectional_layered_breadth_first,
    greedy_best_first,
    layered_breadth_first,
)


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


def test_layered_bfs_finds_one_move_ac_solution():
    item = challenge()
    result = layered_breadth_first(
        item, SearchLimits(max_expanded=20, max_depth=1))
    assert result.moves == (3,)
    assert official.verify(item, result.moves, LIMITS)["ok"]


def test_layered_bfs_reports_completed_depth_bound():
    item = challenge()
    result = layered_breadth_first(
        item, SearchLimits(max_expanded=20, max_depth=0))
    assert result.moves is None
    assert result.reason == "depth_exhausted"


def test_layered_bfs_returns_a_shortest_two_move_path():
    item = challenge()
    item["initial_relators"] = [[-1], [-2]]
    too_shallow = layered_breadth_first(
        item, SearchLimits(max_expanded=100, max_depth=1))
    assert too_shallow.moves is None
    assert too_shallow.reason == "depth_exhausted"

    result = layered_breadth_first(
        item, SearchLimits(max_expanded=100, max_depth=2))
    assert len(result.moves) == 2
    assert official.verify(item, result.moves, LIMITS)["ok"]


def test_layered_bfs_reports_length_pruning_as_incomplete():
    item = challenge()
    item["initial_relators"] = [[1, 1], [2]]
    result = layered_breadth_first(item, SearchLimits(
        max_expanded=20, max_depth=1, max_total_length=2))
    assert result.moves is None
    assert result.reason == "length_bound"


def test_bidirectional_bfs_returns_a_shortest_two_move_path():
    item = challenge()
    item["initial_relators"] = [[-1], [-2]]
    too_shallow = bidirectional_layered_breadth_first(
        item, SearchLimits(max_expanded=100, max_depth=1))
    assert too_shallow.moves is None
    assert too_shallow.reason == "depth_exhausted"

    result = bidirectional_layered_breadth_first(
        item, SearchLimits(max_expanded=100, max_depth=2))
    assert len(result.moves) == 2
    assert official.verify(item, result.moves, LIMITS)["ok"]


def test_bidirectional_bfs_meets_on_a_nontrivial_state():
    item = challenge()
    item["initial_relators"] = [[-1, 2], [2]]
    result = bidirectional_layered_breadth_first(
        item, SearchLimits(max_expanded=1000, max_depth=2))
    assert len(result.moves) == 2
    assert official.verify(item, result.moves, LIMITS)["ok"]


def test_bidirectional_bfs_reports_incomplete_budgets():
    item = challenge()
    item["initial_relators"] = [[1, 1], [2]]
    result = bidirectional_layered_breadth_first(
        item, SearchLimits(max_expanded=0, max_depth=3))
    assert result.reason == "node_budget"

    result = bidirectional_layered_breadth_first(item, SearchLimits(
        max_expanded=100, max_depth=1, max_total_length=2))
    assert result.reason == "length_bound"

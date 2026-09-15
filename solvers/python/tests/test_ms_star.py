import json

from acc_search.ms_star import _descriptor_sequence, compile_ms_star, star_word
from acc_search.ms1 import plan_rewrites
from acc_search.official import verify


def test_closed_form_schedule_matches_word_rewrite_count():
    for n in range(1, 11):
        assert len(tuple(_descriptor_sequence(n))) == 2 ** n - 1
        assert len(plan_rewrites(star_word(n)).steps) == 2 ** n - 1


def test_all_corpus_ms_star_representatives_verify_officially():
    manifest = json.load(open(
        "competition/tools/verifier/data/manifest.json", encoding="utf-8"))
    wanted = {
        "ac-00106", "ac-00676", "ac-01523", "ac-01784", "ac-01950",
        "ac-02033", "ac-03079", "ac-03773", "ac-03984", "ac-04042",
        "ac-05586", "ac-06018", "ac-06727", "ac-06796",
    }
    challenges = {challenge["challenge_id"]: challenge
                  for challenge in manifest["challenges"]
                  if challenge["challenge_id"] in wanted}
    assert set(challenges) == wanted
    verified = unavailable = 0
    for challenge in challenges.values():
        result = compile_ms_star(challenge)
        if result.moves is None:
            assert result.reason == "ms_star_official_work_bound"
            unavailable += 1
        else:
            assert verify(challenge, result.moves, manifest["limits"])["ok"]
            verified += 1
    assert (verified, unavailable) == (12, 2)

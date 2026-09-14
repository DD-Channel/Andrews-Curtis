from acc_search.classify import (
    FAMILY_AK,
    ak_presentation,
    classify_challenge,
    classify_manifest,
    load_ak_index,
    summarize,
)
from acc_search.ms import load_index

import json


def test_ak_recognition_under_signed_generator_permutation():
    relators = ak_presentation(3)
    challenge = {
        "challenge_id": "ac-test",
        "initial_relators": [[-letter for letter in relators[1]],
                             [-letter for letter in relators[0]]],
    }
    row = classify_challenge(challenge, {}, load_ak_index())
    assert row["family"] == FAMILY_AK
    assert row["family_parameter"] == "n=3"


def test_non_match_is_explicitly_unclassified():
    challenge = {"challenge_id": "ac-test",
                 "initial_relators": [[1], [2]]}
    row = classify_challenge(challenge, {}, load_ak_index())
    assert row["family"] == "unclassified"


def test_official_manifest_family_counts():
    with open("competition/tools/verifier/data/manifest.json",
              encoding="utf-8") as source:
        manifest = json.load(source)
    ms_index = load_index(
        "competition/tools/verifier/data/ms1190_metadata.csv")
    rows = classify_manifest(manifest, ms_index, load_ak_index())
    result = summarize(rows, manifest)
    assert result["family_counts"] == {
        "akbulut-kirby": 12,
        "miller-schupp": 733,
        "unclassified": 9370,
    }
    assert result["ms_status_counts"] == {"open": 550,
                                          "uncertified": 183}

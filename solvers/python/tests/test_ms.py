import csv

from acc_search import ms


def test_identify_reconstructed_ms_under_published_symmetries(tmp_path):
    metadata = tmp_path / "ms.csv"
    with metadata.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=(
            "seq", "n", "w_vector", "status_at_freeze", "reported_class"))
        writer.writeheader()
        writer.writerow({"seq": 1, "n": 2, "w_vector": "-2",
                         "status_at_freeze": "open", "reported_class": ""})
    index = ms.load_index(metadata)
    instance = next(iter(index.values()))
    r0, r1 = ms.presentation(instance)
    challenge = {"initial_relators": [list(ms.canonical_word(r1)),
                                       list(ms.canonical_word(r0))]}
    assert ms.identify(challenge, index) == instance


def test_published_metadata_has_expected_status_counts():
    index = ms.load_index(
        "competition/tools/verifier/data/ms1190_metadata.csv")
    counts = {}
    for instance in index.values():
        counts[instance.status_at_freeze] = counts.get(
            instance.status_at_freeze, 0) + 1
    assert counts == {"certified": 424, "uncertified": 216, "open": 550}

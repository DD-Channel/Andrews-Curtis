import csv
import itertools

from acc_search import ms


def test_linear_canonical_word_matches_rotation_definition():
    for size in range(1, 7):
        for word in itertools.product((-2, -1, 1, 2), repeat=size):
            reduced = ms.cyclic_reduce(word)
            if not reduced:
                assert ms.canonical_word(word) == ()
                continue
            inverse = tuple(-letter for letter in reversed(reduced))
            rotations = [reduced[i:] + reduced[:i]
                         for i in range(len(reduced))]
            rotations += [inverse[i:] + inverse[:i]
                          for i in range(len(inverse))]
            assert ms.canonical_word(word) == min(rotations)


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

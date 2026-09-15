"""Recognition of the published Miller--Schupp benchmark instances."""

from dataclasses import dataclass
import csv

from verifier import core


@dataclass(frozen=True)
class MillerSchuppInstance:
    sequence: int
    n: int
    w: tuple[int, ...]
    status_at_freeze: str
    reported_class: str


def cyclic_reduce(word):
    word = core.free_reduce(word)
    start = 0
    end = len(word)
    while end - start >= 2 and word[start] == -word[end - 1]:
        start += 1
        end -= 1
    return word[start:end]


def _minimal_rotation(word):
    """Lexicographically least cyclic rotation using Booth's algorithm."""
    size = len(word)
    if size < 2:
        return word
    doubled = word + word
    left, right, offset = 0, 1, 0
    while left < size and right < size and offset < size:
        first = doubled[left + offset]
        second = doubled[right + offset]
        if first == second:
            offset += 1
            continue
        if first > second:
            left = left + offset + 1
            if left == right:
                left += 1
        else:
            right = right + offset + 1
            if left == right:
                right += 1
        offset = 0
    start = min(left, right)
    return doubled[start:start + size]


def canonical_word(word):
    """Canonical key modulo free/cyclic reduction, rotation, and inversion."""
    word = cyclic_reduce(tuple(word))
    if not word:
        return ()
    inverse = core.invert(word)
    return min(_minimal_rotation(word), _minimal_rotation(inverse))


def canonical_state(state):
    """Canonical key modulo relator order and per-relator dihedral action."""
    words = (canonical_word(state[0]), canonical_word(state[1]))
    return tuple(sorted(words, key=lambda word: (len(word), word)))


def presentation(instance):
    n = instance.n
    first = (-1,) + (2,) * n + (1,) + (-2,) * (n + 1)
    second = (1,) + core.invert(instance.w)
    return core.free_reduce(first), core.free_reduce(second)


def load_index(path):
    """Load public MS-1190 metadata as canonical presentation -> metadata."""
    index = {}
    with open(path, newline="", encoding="utf-8") as source:
        for row in csv.DictReader(source):
            instance = MillerSchuppInstance(
                sequence=int(row["seq"]),
                n=int(row["n"]),
                w=tuple(map(int, row["w_vector"].split())),
                status_at_freeze=row["status_at_freeze"],
                reported_class=row["reported_class"],
            )
            key = canonical_state(presentation(instance))
            if key in index:
                raise ValueError("duplicate Miller--Schupp canonical state")
            index[key] = instance
    return index


def identify(challenge, index):
    state = tuple(tuple(word) for word in challenge["initial_relators"])
    return index.get(canonical_state(state))

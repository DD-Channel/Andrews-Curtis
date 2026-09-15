import { describe, expect, it } from "vitest";
import { deriveMoveCandidate, deriveMoveCandidates } from "../src/application/move-candidates";
import { applyMove, type Presentation } from "../src/domain/ac";
describe("move candidates", () => {
  const state: Presentation = [
    [1, 2],
    [-2, 1],
  ];
  const candidates = deriveMoveCandidates(state);
  it("derives every official move exactly once with matching results", () => {
    expect(candidates.map((c) => c.moveId)).toEqual([...Array(14).keys()]);
    for (const candidate of candidates)
      expect(candidate.result.after).toEqual(applyMove(state, candidate.moveId));
  });
  it("restricts multiplication cancellation counts to the join", () => {
    const candidate = deriveMoveCandidates([
      [1, 2],
      [-2, -1],
    ])[2];
    expect(candidate.boundaryCancellationCount).toBe(2);
    expect(candidate.cancellationCount).toBe(2);
  });
  it("only labels trace-supported conjugations as rotations", () => {
    const rotations = deriveMoveCandidates([[1, 2], [2]])
      .slice(6, 10)
      .filter((c) => c.rotationInterpretation);
    expect(rotations.map((c) => c.moveId)).toEqual([7, 8]);
    expect(rotations.every((c) => c.lengthDelta === 0 && c.cancellationCount === 1)).toBe(true);
  });
  it("uses the same single-move presentation model in route and preview projections", () => {
    for (const candidate of candidates) {
      const single = deriveMoveCandidate(state, candidate.moveId);
      expect(single.label).toBe(candidate.label);
      expect(single.presentation).toEqual(candidate.presentation);
    }
    const multiplied = candidates[2];
    expect(multiplied.presentation).toMatchObject({
      kind: "multiplication",
      topLabel: "r₀",
      bottomLabel: "r₁",
    });
  });
});

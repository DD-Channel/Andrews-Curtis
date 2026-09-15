import { describe, expect, it } from "vitest";
import {
  applyMove,
  applyMoveDetailed,
  freeReduce,
  freeReduceWithTrace,
  invert,
  TARGET,
  type Presentation,
} from "../src/domain/ac";
import { validateCertificate } from "../src/domain/certificate";
const limits = { max_path_length: 100, max_total_relator_length: 100, max_work: 1000 };
describe("AC core", () => {
  it("freely reduces and inverts", () => {
    expect(freeReduce([1, 2, -2, -1, 2])).toEqual([2]);
    expect(invert([1, -2])).toEqual([2, -1]);
  });
  it("traces cascade and zero-cancellation reductions exactly", () => {
    const reduced = freeReduceWithTrace([1, 2, -2, -1, 2]);
    expect(reduced.word).toEqual([2]);
    expect(reduced.trace.cancellations).toEqual([
      { leftSourceIndex: 1, rightSourceIndex: 2, generator: 2 },
      { leftSourceIndex: 0, rightSourceIndex: 3, generator: 1 },
    ]);
    expect(reduced.trace.survivingSourceIndices).toEqual([4]);
    expect(freeReduceWithTrace([1, 2]).trace.cancellations).toEqual([]);
  });
  it("all moves have their official inverse", () => {
    const state: Presentation = [
      [1, 2, 1],
      [-2, 1],
    ];
    const inverse = [0, 1, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12];
    for (let m = 0; m < 14; m++) expect(applyMove(applyMove(state, m), inverse[m])).toEqual(state);
  });
  it("uses the detailed result as the one move semantics", () => {
    const state: Presentation = [
      [1, 2, -1],
      [-2, 1],
    ];
    for (let m = 0; m < 14; m++)
      expect(applyMoveDetailed(state, m as never).after).toEqual(applyMove(state, m));
  });
  it("reports limits and target", () => {
    expect(validateCertificate(TARGET, [], limits).ok).toBe(true);
    expect(validateCertificate(TARGET, [14], limits)).toMatchObject({
      ok: false,
      code: "E_BAD_MOVE_ID",
      moveIndex: 0,
    });
    expect(validateCertificate(TARGET, [0], limits).code).toBe("E_NOT_TARGET");
  });
});

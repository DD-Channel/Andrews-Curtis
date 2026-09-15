import { describe, expect, it } from "vitest";
import { applyMove, freeReduce, invert, replay, TARGET, type Presentation } from "../src/domain/ac";
const limits = { max_path_length: 100, max_total_relator_length: 100, max_work: 1000 };
describe("AC core", () => {
  it("freely reduces and inverts", () => {
    expect(freeReduce([1, 2, -2, -1, 2])).toEqual([2]);
    expect(invert([1, -2])).toEqual([2, -1]);
  });
  it("all moves have their official inverse", () => {
    const state: Presentation = [
      [1, 2, 1],
      [-2, 1],
    ];
    const inverse = [0, 1, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10, 13, 12];
    for (let m = 0; m < 14; m++) expect(applyMove(applyMove(state, m), inverse[m])).toEqual(state);
  });
  it("reports limits and target", () => {
    expect(replay(TARGET, [], limits).ok).toBe(true);
    expect(replay(TARGET, [14], limits)).toMatchObject({
      ok: false,
      code: "E_BAD_MOVE_ID",
      moveIndex: 0,
    });
    expect(replay(TARGET, [0], limits).code).toBe("E_NOT_TARGET");
  });
});

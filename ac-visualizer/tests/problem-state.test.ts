import { describe, expect, it } from "vitest";
import { applyMove, type Presentation } from "../src/domain/ac";
import { ProblemState } from "../src/workspace/problem-state";

const initial: Presentation = [
  [1, 2, -1],
  [2, 1],
];

describe("ProblemState", () => {
  it("accepts exactly the editable AC operations 0–13", () => {
    expect(ProblemState.fromMoves("ac-test", initial, [0, 13]).operations).toEqual([0, 13]);
    for (const operation of [-1, 14, 15, 16, 1.5, "1"])
      expect(() => ProblemState.create("ac-test", initial).append(operation)).toThrow(RangeError);
  });

  it("loads a known route in order and exposes every step state", () => {
    const problem = ProblemState.fromMoves("ac-test", initial, [0, 2, 6]);
    expect(problem.operations).toEqual([0, 2, 6]);
    expect(problem.stepCount).toBe(3);
    expect(problem.stateAt(0)).toEqual(initial);
    expect(problem.stateAt(2)).toEqual(applyMove(applyMove(initial, 0), 2));
    expect(problem.viewStep(1).viewedStep.state).toEqual(applyMove(initial, 0));
    expect(() => problem.stateAt(4)).toThrow(RangeError);
  });

  it("exports the tail even while a historical step is viewed", () => {
    const solved = ProblemState.fromMoves("ac-test", [[1], [2]], []);
    const exported = solved.viewStep(0).export([[1], [2]], {
      max_path_length: 10,
      max_total_relator_length: 10,
      max_work: 100,
    });
    expect(exported).toMatchObject({ ok: true, validation: { length: 0 } });
    expect(exported.text).toContain("ac-test: []");
  });

  it("permits historical viewing but only appends at the tail", () => {
    const problem = ProblemState.fromMoves("ac-test", initial, [0, 2]);
    const historical = problem.viewStep(1);
    expect(historical.isViewingTail).toBe(false);
    expect(historical.operations).toEqual([0, 2]);
    expect(() => historical.append(6)).toThrow("cannot append while viewing route history");
    expect(problem.append(6).operations).toEqual([0, 2, 6]);
  });

  it("undoes and redoes route steps, clearing redo after a new append", () => {
    const loaded = ProblemState.fromMoves("ac-test", initial, [0, 2, 6]);
    const undone = loaded.undo();
    expect(undone.operations).toEqual([0, 2]);
    expect(undone.canRedo).toBe(true);
    expect(undone.redo().operations).toEqual([0, 2, 6]);

    const replaced = undone.append(7);
    expect(replaced.operations).toEqual([0, 2, 7]);
    expect(replaced.canRedo).toBe(false);
  });
});

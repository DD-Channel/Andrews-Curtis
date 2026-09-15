import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  addMove,
  addMoves,
  createWorkspace,
  duplicateIds,
  migrateWorkspace,
  movesTo,
  pathTo,
  removeStep,
  restoreStep,
} from "../src/workspace/model";
describe("workspace", () => {
  it("branches without merging repeated states", () => {
    let ws = createWorkspace("ac-test", [[1], [2]]);
    const root = ws.rootId;
    ws = addMove(ws, 0);
    const a = ws.selectedId;
    ws = { ...ws, selectedId: root };
    ws = addMove(ws, 0);
    expect(ws.selectedId).not.toBe(a);
    expect(duplicateIds(ws)).toContain(a);
    expect(movesTo(ws)).toEqual([0]);
  });
  it("migrates v1", () => expect(migrateWorkspace({ schemaVersion: 1 }).schemaVersion).toBe(2));
  it("removes and restores an atomic route step", () => {
    const root = createWorkspace("ac-test", [[1], [2]]);
    const moved = addMove(root, 0);
    const nodeId = moved.selectedId;
    const { workspace: undone, step } = removeStep(moved, nodeId);
    expect(undone.selectedId).toBe(root.rootId);
    expect(undone.nodes[nodeId]).toBeUndefined();
    expect(movesTo(undone)).toEqual([]);
    const redone = restoreStep(undone, step);
    expect(redone.selectedId).toBe(nodeId);
    expect(movesTo(redone)).toEqual([0]);
  });
  it("records loaded route steps in move order", () => {
    const root = createWorkspace("ac-test", [[1], [2]]);
    const { workspace, stepIds } = addMoves(root, [0, 2, 6]);
    expect(stepIds).toHaveLength(3);
    expect(stepIds).toEqual(
      pathTo(workspace)
        .slice(1)
        .map((node) => node.id),
    );
    expect(movesTo(workspace)).toEqual([0, 2, 6]);
  });
});

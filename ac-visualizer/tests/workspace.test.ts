import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  addMove,
  createWorkspace,
  duplicateIds,
  migrateWorkspace,
  movesTo,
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
});

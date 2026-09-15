import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  RouteSession,
  restoreCompactSession,
  restoreRecentSession,
} from "../src/application/route-session";
import { db, saveWorkspace } from "../src/workspace/db";
import type { Presentation } from "../src/domain/ac";

const initial: Presentation = [[1, 2], [2]];

describe("route session recovery", () => {
  beforeEach(() => db.workspaces.clear());

  it("round-trips the compact synchronous snapshot and rejects another challenge", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } as Storage;
    const session = RouteSession.fromMoves("ac-a", initial, [0]).viewStep(0);
    expect(session.saveSync(storage)).toBe(true);
    const raw = JSON.parse(values.get("acc-current-session")!);
    expect(restoreCompactSession(initial, "ac-a", raw)?.operations).toEqual([0]);
    expect(restoreCompactSession(initial, "ac-b", raw)).toBeNull();
  });

  it("falls back to the most recently saved valid IndexedDB workspace", async () => {
    const saved = RouteSession.fromMoves("ac-a", initial, [0]);
    await saveWorkspace(saved.snapshot());
    const restored = await restoreRecentSession((id) => (id === "ac-a" ? initial : undefined));
    expect(restored?.operations).toEqual([0]);
  });

  it("rejects stale or corrupt workspace snapshots", () => {
    expect(RouteSession.fromSnapshot({ schemaVersion: 2 }, "ac-a")).toBeNull();
    const snapshot = RouteSession.create("ac-a", initial).snapshot();
    expect(RouteSession.fromSnapshot(snapshot, "ac-b")).toBeNull();
  });
});

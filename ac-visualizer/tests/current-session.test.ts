import { describe, expect, it } from "vitest";
import { loadCurrentSession, saveCurrentSession } from "../src/workspace/current-session";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } as Storage;
}

describe("current session cache", () => {
  it("round-trips the current challenge, route, and viewed step", () => {
    const target = storage();
    expect(
      saveCurrentSession(
        { challengeId: "ac-04359", operations: [3, 7, 2, 9], viewedStep: 2 },
        target,
      ),
    ).toBe(true);
    expect(loadCurrentSession(target)).toEqual({
      version: 1,
      challengeId: "ac-04359",
      operations: [3, 7, 2, 9],
      viewedStep: 2,
    });
  });

  it("ignores malformed, unsupported, and internally inconsistent snapshots", () => {
    for (const value of [
      "not-json",
      JSON.stringify({ version: 2, challengeId: "ac-1", operations: [], viewedStep: 0 }),
      JSON.stringify({ version: 1, challengeId: "ac-1", operations: [14], viewedStep: 1 }),
      JSON.stringify({ version: 1, challengeId: "ac-1", operations: [0], viewedStep: 2 }),
    ]) {
      const target = storage();
      target.setItem("acc-current-session", value);
      expect(loadCurrentSession(target)).toBeNull();
    }
  });

  it("does not crash when browser storage is unavailable", () => {
    const unavailable = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    } as unknown as Storage;
    expect(loadCurrentSession(unavailable)).toBeNull();
    expect(
      saveCurrentSession({ challengeId: "ac-04359", operations: [], viewedStep: 0 }, unavailable),
    ).toBe(false);
  });
});

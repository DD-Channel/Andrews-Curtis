import { describe, expect, it } from "vitest";
import { exportSubmission, parseSubmission } from "../src/domain/submission";
describe("submission TXT", () => {
  it("handles BOM, comments, blank lines and round trips", () => {
    const parsed = parseSubmission(`\uFEFF# hi\r\n\nac-00001: [0, 2, 6] # note\n`);
    expect(parsed).toMatchObject({
      ok: true,
      records: [{ challengeId: "ac-00001", moves: [0, 2, 6], lineNumber: 3 }],
    });
    expect(parseSubmission(exportSubmission("ac-00001", [0, 2, 6])).records[0].moves).toEqual([
      0, 2, 6,
    ]);
  });
  it("locates malformed input", () =>
    expect(parseSubmission("ac-1: nope")).toMatchObject({
      ok: false,
      lineNumber: 1,
      detail: "moves_not_array",
    }));
});

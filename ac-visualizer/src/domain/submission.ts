export interface SubmissionRecord {
  challengeId: string;
  moves: unknown;
  lineNumber: number;
}
export interface ParseResult {
  ok: boolean;
  code?: string;
  detail?: string;
  lineNumber?: number;
  records: SubmissionRecord[];
}
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export function parseSubmission(input: string): ParseResult {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input,
    records: SubmissionRecord[] = [];
  for (const [i, raw] of text.split("\n").entries()) {
    const content = raw.split("#", 1)[0].trim();
    if (!content) continue;
    const colon = content.indexOf(":"),
      challengeId = content.slice(0, colon).trim(),
      payload = content.slice(colon + 1).trim();
    if (colon < 0 || !ID.test(challengeId))
      return {
        ok: false,
        code: "E_MALFORMED",
        detail: "bad_solution_line",
        lineNumber: i + 1,
        records,
      };
    if (!payload.startsWith("["))
      return {
        ok: false,
        code: "E_MALFORMED",
        detail: "moves_not_array",
        lineNumber: i + 1,
        records,
      };
    try {
      records.push({ challengeId, moves: JSON.parse(payload), lineNumber: i + 1 });
    } catch {
      return {
        ok: false,
        code: "E_MALFORMED",
        detail: "bad_moves_json",
        lineNumber: i + 1,
        records,
      };
    }
  }
  if (!records.length) return { ok: false, code: "E_MALFORMED", detail: "no_solutions", records };
  return { ok: true, records };
}
export const exportSubmission = (id: string, moves: number[], note?: string) =>
  `${note ? `# ${note.replaceAll("\n", " ")}\n` : ""}${id}: ${JSON.stringify(moves)}\n`;

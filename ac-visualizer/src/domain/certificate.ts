import {
  MOVE_SPEC_VERSION,
  applyMove,
  isTarget,
  totalLength,
  type MoveId,
  type Presentation,
} from "./ac";

export interface CertificateLimits {
  max_path_length: number;
  max_total_relator_length: number;
  max_work: number;
}

export type CertificateErrorCode =
  | "E_MALFORMED"
  | "E_SPEC_MISMATCH"
  | "E_PATH_TOO_LONG"
  | "E_BAD_MOVE_ID"
  | "E_LENGTH_LIMIT"
  | "E_WORK_BUDGET"
  | "E_NOT_TARGET";

export interface CertificateResult {
  readonly ok: boolean;
  readonly code?: CertificateErrorCode;
  readonly moveIndex: number | null;
  readonly states: readonly Presentation[];
  readonly length: number;
  readonly peak: number;
  readonly work: number;
  readonly expected?: typeof MOVE_SPEC_VERSION;
}

const failure = (
  code: CertificateErrorCode,
  moveIndex: number | null,
  states: readonly Presentation[],
  length: number,
  peak: number,
  work: number,
): CertificateResult => ({ ok: false, code, moveIndex, states, length, peak, work });

export function validateCertificate(
  initial: Presentation,
  moves: unknown,
  limits: CertificateLimits,
  moveSpecVersion = MOVE_SPEC_VERSION,
): CertificateResult {
  const states: Presentation[] = [[[...initial[0]], [...initial[1]]]];
  let peak = totalLength(initial);
  let work = peak;
  if (moveSpecVersion !== MOVE_SPEC_VERSION)
    return {
      ...failure("E_SPEC_MISMATCH", null, states, 0, peak, work),
      expected: MOVE_SPEC_VERSION,
    };
  if (!Array.isArray(moves)) return failure("E_MALFORMED", null, states, 0, peak, work);
  if (moves.length > limits.max_path_length)
    return failure("E_PATH_TOO_LONG", null, states, moves.length, peak, work);
  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    if (!Number.isInteger(move) || move < 0 || move >= 14)
      return failure("E_BAD_MOVE_ID", i, states, moves.length, peak, work);
    const state = applyMove(states.at(-1)!, move as MoveId);
    states.push(state);
    const currentLength = totalLength(state);
    peak = Math.max(peak, currentLength);
    if (currentLength > limits.max_total_relator_length)
      return failure("E_LENGTH_LIMIT", i, states, moves.length, peak, work);
    work += currentLength;
    if (work > limits.max_work)
      return failure("E_WORK_BUDGET", i, states, moves.length, peak, work);
  }
  return isTarget(states.at(-1)!)
    ? { ok: true, moveIndex: null, states, length: moves.length, peak, work }
    : failure("E_NOT_TARGET", null, states, moves.length, peak, work);
}

export interface SubmissionRecord {
  challengeId: string;
  moves: unknown;
  lineNumber: number;
}
export interface ParseResult {
  ok: boolean;
  code?: "E_MALFORMED";
  detail?: string;
  lineNumber?: number;
  records: SubmissionRecord[];
}
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export function parseCertificateTxt(input: string): ParseResult {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: SubmissionRecord[] = [];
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
  return records.length
    ? { ok: true, records }
    : { ok: false, code: "E_MALFORMED", detail: "no_solutions", records };
}

export const formatCertificateTxt = (id: string, moves: readonly number[], note?: string) =>
  `${note ? `# ${note.replaceAll("\n", " ")}\n` : ""}${id}: ${JSON.stringify(moves)}\n`;

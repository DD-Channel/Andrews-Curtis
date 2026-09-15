export type Word = number[];
export type Presentation = [Word, Word];
export const TARGET: Presentation = [[1], [2]];
export const MOVE_SPEC_VERSION = "ac-r2-v1";
export const MOVES = [
  "r₀ ← r₀⁻¹",
  "r₁ ← r₁⁻¹",
  "r₀ ← r₀r₁",
  "r₀ ← r₀r₁⁻¹",
  "r₁ ← r₁r₀",
  "r₁ ← r₁r₀⁻¹",
  "r₀ ← xr₀x⁻¹",
  "r₀ ← x⁻¹r₀x",
  "r₀ ← yr₀y⁻¹",
  "r₀ ← y⁻¹r₀y",
  "r₁ ← xr₁x⁻¹",
  "r₁ ← x⁻¹r₁x",
  "r₁ ← yr₁y⁻¹",
  "r₁ ← y⁻¹r₁y",
] as const;
export function freeReduce(word: readonly number[]): Word {
  const out: number[] = [];
  for (const x of word) out.at(-1) === -x ? out.pop() : out.push(x);
  return out;
}
export const invert = (word: readonly number[]): Word => [...word].reverse().map((x) => -x);
export function applyMove(state: Presentation, move: number): Presentation {
  const [r0, r1] = state;
  if (move === 0) return [invert(r0), [...r1]];
  if (move === 1) return [[...r0], invert(r1)];
  if (move === 2) return [freeReduce([...r0, ...r1]), [...r1]];
  if (move === 3) return [freeReduce([...r0, ...invert(r1)]), [...r1]];
  if (move === 4) return [[...r0], freeReduce([...r1, ...r0])];
  if (move === 5) return [[...r0], freeReduce([...r1, ...invert(r0)])];
  if (move >= 6 && move <= 13) {
    const i = move < 10 ? 0 : 1,
      g = [1, -1, 2, -2][move - (i ? 10 : 6)],
      next: Presentation = [[...r0], [...r1]];
    next[i] = freeReduce([g, ...next[i], -g]);
    return next;
  }
  throw new RangeError(`bad move id: ${move}`);
}
export const totalLength = (s: Presentation) => s[0].length + s[1].length;
export const stateKey = (s: Presentation) => JSON.stringify(s);
export const isTarget = (s: Presentation) => stateKey(s) === stateKey(TARGET);
export function exponentSums(w: Word): [number, number] {
  return [1, 2].map((g) => w.reduce((n, x) => n + (x === g ? 1 : x === -g ? -1 : 0), 0)) as [
    number,
    number,
  ];
}
export interface Limits {
  max_path_length: number;
  max_total_relator_length: number;
  max_work: number;
}
export type ReplayResult = {
  ok: boolean;
  code?: string;
  moveIndex?: number | null;
  states: Presentation[];
  length: number;
  peak: number;
  work: number;
};
export function replay(initial: Presentation, moves: unknown, limits: Limits): ReplayResult {
  const states: Presentation[] = [[[...initial[0]], [...initial[1]]]];
  let peak = totalLength(initial),
    work = peak;
  if (!Array.isArray(moves))
    return { ok: false, code: "E_MALFORMED", moveIndex: null, states, length: 0, peak, work };
  if (moves.length > limits.max_path_length)
    return {
      ok: false,
      code: "E_PATH_TOO_LONG",
      moveIndex: null,
      states,
      length: moves.length,
      peak,
      work,
    };
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (!Number.isInteger(m) || m < 0 || m >= 14)
      return {
        ok: false,
        code: "E_BAD_MOVE_ID",
        moveIndex: i,
        states,
        length: moves.length,
        peak,
        work,
      };
    const s = applyMove(states.at(-1)!, m);
    states.push(s);
    const t = totalLength(s);
    peak = Math.max(peak, t);
    if (t > limits.max_total_relator_length)
      return {
        ok: false,
        code: "E_LENGTH_LIMIT",
        moveIndex: i,
        states,
        length: moves.length,
        peak,
        work,
      };
    work += t;
    if (work > limits.max_work)
      return {
        ok: false,
        code: "E_WORK_BUDGET",
        moveIndex: i,
        states,
        length: moves.length,
        peak,
        work,
      };
  }
  const ok = isTarget(states.at(-1)!);
  return {
    ok,
    code: ok ? undefined : "E_NOT_TARGET",
    moveIndex: null,
    states,
    length: moves.length,
    peak,
    work,
  };
}

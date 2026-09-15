export type Generator = 1 | -1 | 2 | -2;
export type Word = readonly Generator[];
export type Presentation = readonly [Word, Word];
export type MoveId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
export type RelatorIndex = 0 | 1;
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

export type SourceKind = "target" | "other" | "other-inverse" | "conjugator";
export interface SourceToken {
  readonly value: Generator;
  readonly sourceIndex: number;
  readonly source: SourceKind;
}
export interface Cancellation {
  readonly leftSourceIndex: number;
  readonly rightSourceIndex: number;
  readonly generator: 1 | 2;
}
export interface ReductionTrace {
  readonly sourceTokens: readonly SourceToken[];
  readonly cancellations: readonly Cancellation[];
  readonly survivingSourceIndices: readonly number[];
}
export interface ReductionResult {
  readonly word: Word;
  readonly trace: ReductionTrace;
}
export interface MoveResult {
  readonly moveId: MoveId;
  readonly before: Presentation;
  readonly unreduced: Presentation;
  readonly after: Presentation;
  readonly reduction: readonly [ReductionTrace, ReductionTrace];
  readonly targetRelator: RelatorIndex;
  readonly totalLengthBefore: number;
  readonly totalLengthAfter: number;
}

const isGenerator = (v: number): v is Generator => v === 1 || v === -1 || v === 2 || v === -2;
export function asPresentation(
  value: readonly [readonly number[], readonly number[]],
): Presentation {
  if (!value[0].every(isGenerator) || !value[1].every(isGenerator))
    throw new TypeError("presentation contains a generator outside ±1, ±2");
  return value as Presentation;
}
const sourcesFor = (word: Word, source: SourceKind = "target"): SourceToken[] =>
  word.map((value, sourceIndex) => ({ value, sourceIndex, source }));
export function freeReduceWithTrace(
  word: Word,
  sources: readonly SourceToken[] = sourcesFor(word),
): ReductionResult {
  if (sources.length !== word.length) throw new RangeError("source/token length mismatch");
  const stack: number[] = [],
    cancellations: Cancellation[] = [];
  for (let i = 0; i < word.length; i++) {
    const left = stack.at(-1);
    if (left !== undefined && word[left] === -word[i]) {
      stack.pop();
      cancellations.push({
        leftSourceIndex: left,
        rightSourceIndex: i,
        generator: Math.abs(word[i]) as 1 | 2,
      });
    } else stack.push(i);
  }
  return {
    word: stack.map((i) => word[i]),
    trace: {
      sourceTokens: sources.map((s, i) => ({ ...s, sourceIndex: i })),
      cancellations,
      survivingSourceIndices: stack,
    },
  };
}
export const freeReduce = (word: Word): Word => freeReduceWithTrace(word).word;
export const invert = (word: Word): Word => [...word].reverse().map((x) => -x as Generator);
const identityTrace = (word: Word): ReductionTrace => ({
  sourceTokens: sourcesFor(word),
  cancellations: [],
  survivingSourceIndices: word.map((_, i) => i),
});

export function applyMoveDetailed(state: Presentation, moveId: MoveId): MoveResult {
  const before: Presentation = [[...state[0]], [...state[1]]];
  const targetRelator: RelatorIndex =
    moveId === 1 || (moveId >= 4 && moveId <= 5) || moveId >= 10 ? 1 : 0;
  let targetWord: Word, sources: SourceToken[];
  if (moveId <= 1) {
    targetWord = invert(state[targetRelator]);
    sources = sourcesFor(targetWord);
  } else if (moveId <= 5) {
    const other: RelatorIndex = targetRelator === 0 ? 1 : 0,
      inverseOther = moveId === 3 || moveId === 5;
    const appended = inverseOther ? invert(state[other]) : state[other];
    targetWord = [...state[targetRelator], ...appended];
    sources = [
      ...sourcesFor(state[targetRelator]),
      ...sourcesFor(appended, inverseOther ? "other-inverse" : "other"),
    ];
  } else {
    const offset = targetRelator === 0 ? 6 : 10,
      g = [1, -1, 2, -2][moveId - offset] as Generator;
    targetWord = [g, ...state[targetRelator], -g as Generator];
    sources = [
      { value: g, sourceIndex: 0, source: "conjugator" },
      ...sourcesFor(state[targetRelator]),
      { value: -g as Generator, sourceIndex: targetWord.length - 1, source: "conjugator" },
    ];
  }
  const reduced = freeReduceWithTrace(targetWord, sources);
  const unreduced: [Word, Word] = [[...state[0]], [...state[1]]],
    after: [Word, Word] = [[...state[0]], [...state[1]]];
  unreduced[targetRelator] = targetWord;
  after[targetRelator] = reduced.word;
  const reduction: [ReductionTrace, ReductionTrace] = [
    identityTrace(state[0]),
    identityTrace(state[1]),
  ];
  reduction[targetRelator] = reduced.trace;
  return {
    moveId,
    before,
    unreduced,
    after,
    reduction,
    targetRelator,
    totalLengthBefore: totalLength(before),
    totalLengthAfter: totalLength(after),
  };
}
export function applyMove(state: Presentation, move: number): Presentation {
  if (!Number.isInteger(move) || move < 0 || move > 13)
    throw new RangeError(`bad move id: ${move}`);
  return applyMoveDetailed(state, move as MoveId).after;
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

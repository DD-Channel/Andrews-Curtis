import {
  MOVES,
  applyMoveDetailed,
  type MoveId,
  type MoveResult,
  type Presentation,
  type RelatorIndex,
  type Generator,
} from "../domain/ac";
export type MoveKind = "inversion" | "multiplication" | "conjugation";
export type EffectClass = "shorter" | "same-length" | "longer";
export interface RotationInterpretation {
  readonly direction: "left" | "right";
  readonly movedEndpoint: "first" | "last";
}
export interface MoveCandidate {
  readonly moveId: MoveId;
  readonly kind: MoveKind;
  readonly targetRelator: RelatorIndex;
  readonly label: string;
  readonly result: MoveResult;
  readonly effect: EffectClass;
  readonly lengthDelta: number;
  readonly cancellationCount: number;
  readonly boundaryCancellationCount: number;
  readonly rotationInterpretation?: RotationInterpretation;
  readonly presentation: MovePresentation;
}
export type PresentedToken =
  | {
      readonly kind: "token";
      readonly value: Generator;
      readonly state: "normal" | "introduced" | "cancelling";
    }
  | { readonly kind: "fill" }
  | { readonly kind: "removed" };
export interface MultiplicationPresentation {
  readonly kind: "multiplication";
  readonly topLabel: string;
  readonly bottomLabel: string;
  readonly topSide: "join-target" | "join-appended";
  readonly bottomSide: "join-target" | "join-appended";
  readonly top: readonly PresentedToken[];
  readonly bottom: readonly PresentedToken[];
  readonly resultLeft: readonly PresentedToken[];
  readonly resultRight: readonly PresentedToken[];
  readonly unchangedRelator: RelatorIndex;
}
export interface ConjugationPresentation {
  readonly kind: "conjugation";
  readonly before: readonly PresentedToken[];
  readonly unreduced: readonly PresentedToken[];
  readonly after: readonly PresentedToken[];
  readonly interpretationLabel: string;
}
export interface InversionPresentation {
  readonly kind: "inversion";
}
export type MovePresentation =
  MultiplicationPresentation | ConjugationPresentation | InversionPresentation;
function rotation(result: MoveResult): RotationInterpretation | undefined {
  if (result.moveId < 6 || result.totalLengthAfter !== result.totalLengthBefore) return;
  const trace = result.reduction[result.targetRelator],
    n = trace.sourceTokens.length;
  const left = trace.cancellations.some((c) => c.leftSourceIndex === 0 && c.rightSourceIndex === 1);
  const right = trace.cancellations.some(
    (c) => c.leftSourceIndex === n - 2 && c.rightSourceIndex === n - 1,
  );
  if (left !== right)
    return left
      ? { direction: "left", movedEndpoint: "first" }
      : { direction: "right", movedEndpoint: "last" };
}
const token = (
  value: Generator,
  state: "normal" | "introduced" | "cancelling" = "normal",
): PresentedToken => ({ kind: "token", value, state });

function multiplicationPresentation(
  result: MoveResult,
  boundaryCancellationCount: number,
): MultiplicationPresentation {
  const r = result.targetRelator,
    other: RelatorIndex = r === 0 ? 1 : 0,
    target = result.before[r],
    appended = result.unreduced[r].slice(target.length),
    inverseOther = result.moveId === 3 || result.moveId === 5;
  const operand = (
    word: readonly Generator[],
    side: "join-target" | "join-appended",
    introduced: boolean,
  ) =>
    word.map((value, index) =>
      token(
        value,
        (
          side === "join-target"
            ? index >= word.length - boundaryCancellationCount
            : index < boundaryCancellationCount
        )
          ? "cancelling"
          : introduced
            ? "introduced"
            : "normal",
      ),
    );
  const trace = result.reduction[r],
    joinIndex = target.length - boundaryCancellationCount,
    stateAt = (index: number) =>
      trace.sourceTokens[trace.survivingSourceIndices[index]]?.source === "target"
        ? "normal"
        : "introduced";
  const removed = Array.from(
    { length: boundaryCancellationCount },
    () => ({ kind: "removed" }) as const,
  );
  const resultTokens = result.after[r].map((value, index) => token(value, stateAt(index)));
  return {
    kind: "multiplication",
    topLabel: inverseOther && other === 0 ? "r₀⁻¹" : "r₀",
    bottomLabel: inverseOther && other === 1 ? "r₁⁻¹" : "r₁",
    topSide: r === 0 ? "join-target" : "join-appended",
    bottomSide: r === 1 ? "join-target" : "join-appended",
    top: operand(r === 0 ? target : appended, r === 0 ? "join-target" : "join-appended", r !== 0),
    bottom: operand(
      r === 1 ? target : appended,
      r === 1 ? "join-target" : "join-appended",
      r !== 1,
    ),
    resultLeft: [...resultTokens.slice(0, joinIndex), ...removed],
    resultRight: [...removed, ...resultTokens.slice(joinIndex)],
    unchangedRelator: other,
  };
}

function conjugationPresentation(
  result: MoveResult,
  interpretation?: RotationInterpretation,
): ConjugationPresentation {
  const r = result.targetRelator,
    trace = result.reduction[r],
    before: PresentedToken[] = [
      { kind: "fill" },
      ...result.before[r].map((value) => token(value)),
      { kind: "fill" },
    ],
    unreduced = trace.sourceTokens.map((entry) =>
      token(entry.value, entry.source === "conjugator" ? "introduced" : "normal"),
    ),
    after: PresentedToken[] = Array.from({ length: before.length }, () => ({ kind: "fill" }));
  const resultIndexBySource = new Map(
    trace.survivingSourceIndices.map((sourceIndex, resultIndex) => [sourceIndex, resultIndex]),
  );
  trace.sourceTokens.forEach((entry, sourceIndex) => {
    const resultIndex = resultIndexBySource.get(sourceIndex);
    if (resultIndex !== undefined)
      after[sourceIndex] = token(
        result.after[r][resultIndex],
        entry.source === "conjugator" ? "introduced" : "normal",
      );
    else if (entry.source === "target") after[sourceIndex] = { kind: "removed" };
  });
  return {
    kind: "conjugation",
    before,
    unreduced,
    after,
    interpretationLabel: interpretation
      ? `循环${interpretation.direction === "left" ? "左" : "右"}移`
      : "普通共轭",
  };
}

export function deriveMoveCandidate(state: Presentation, moveId: MoveId): MoveCandidate {
  const result = applyMoveDetailed(state, moveId);
  const kind: MoveKind = moveId < 2 ? "inversion" : moveId < 6 ? "multiplication" : "conjugation";
  const trace = result.reduction[result.targetRelator];
  const boundaryCancellationCount =
    kind === "multiplication"
      ? trace.cancellations.filter(
          (c) =>
            trace.sourceTokens[c.leftSourceIndex].source === "target" &&
            trace.sourceTokens[c.rightSourceIndex].source !== "target",
        ).length
      : 0;
  const lengthDelta = result.totalLengthAfter - result.totalLengthBefore,
    rotationInterpretation = rotation(result);
  const presentation: MovePresentation =
    kind === "multiplication"
      ? multiplicationPresentation(result, boundaryCancellationCount)
      : kind === "conjugation"
        ? conjugationPresentation(result, rotationInterpretation)
        : { kind: "inversion" };
  return {
    moveId,
    kind,
    targetRelator: result.targetRelator,
    label: rotationInterpretation
      ? `循环${rotationInterpretation.direction === "left" ? "左" : "右"}移`
      : MOVES[moveId],
    result,
    effect: lengthDelta < 0 ? "shorter" : lengthDelta > 0 ? "longer" : "same-length",
    lengthDelta,
    cancellationCount: trace.cancellations.length,
    boundaryCancellationCount,
    presentation,
    ...(rotationInterpretation ? { rotationInterpretation } : {}),
  };
}
export function deriveMoveCandidates(state: Presentation): readonly MoveCandidate[] {
  return Array.from({ length: 14 }, (_, raw) => deriveMoveCandidate(state, raw as MoveId));
}

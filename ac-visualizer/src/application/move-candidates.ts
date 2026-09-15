import {
  MOVES,
  applyMoveDetailed,
  type MoveId,
  type MoveResult,
  type Presentation,
  type RelatorIndex,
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
}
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
export function deriveMoveCandidates(state: Presentation): readonly MoveCandidate[] {
  return Array.from({ length: 14 }, (_, raw) => {
    const moveId = raw as MoveId,
      result = applyMoveDetailed(state, moveId);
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
      ...(rotationInterpretation ? { rotationInterpretation } : {}),
    };
  });
}

import type { Generator, ReductionTrace, Word } from "../domain/ac";
import type { EffectClass, MoveKind } from "../application/move-candidates";

export type TokenState = "normal" | "introduced" | "cancelling" | "surviving";
export const generatorName = (value: Generator) =>
  `${Math.abs(value) === 1 ? "x" : "y"}${value < 0 ? " inverse" : ""}`;
export const generatorText = (value: Generator) =>
  `${Math.abs(value) === 1 ? "x" : "y"}${value < 0 ? "⁻¹" : ""}`;
export function GeneratorToken({
  value,
  state = "normal",
  dense = false,
}: {
  value: Generator;
  state?: TokenState;
  dense?: boolean;
}) {
  return (
    <span
      className={`generator-token g${Math.abs(value)} ${value < 0 ? "inverse" : "positive"} ${state} ${dense ? "dense" : ""}`}
      aria-label={generatorName(value)}
    >
      <span className="token-formula">{generatorText(value)}</span>
    </span>
  );
}
export function TokenWord({
  word,
  trace,
  compact = false,
  dense = false,
}: {
  word: Word;
  trace?: ReductionTrace;
  compact?: boolean;
  dense?: boolean;
}) {
  if (!word.length)
    return (
      <span className="empty-word" aria-label="identity word">
        1
      </span>
    );
  const cancelled = new Set(
    trace?.cancellations.flatMap((c) => [c.leftSourceIndex, c.rightSourceIndex]),
  );
  const indexed = word.map((value, sourceIndex) => ({ value, sourceIndex }));
  const shown =
    compact && word.length > 26 ? [...indexed.slice(0, 12), null, ...indexed.slice(-12)] : indexed;
  return (
    <span className="token-word">
      {shown.map((token) =>
        token == null ? (
          <span className="token-ellipsis" key="ellipsis">
            …
          </span>
        ) : (
          <GeneratorToken
            key={`${token.sourceIndex}-${token.value}`}
            value={token.value}
            dense={dense}
            state={
              !trace
                ? "normal"
                : cancelled.has(token.sourceIndex)
                  ? "cancelling"
                  : trace.sourceTokens[token.sourceIndex]?.source !== "target"
                    ? "introduced"
                    : "surviving"
            }
          />
        ),
      )}
    </span>
  );
}
export function EffectBadge({ effect, delta }: { effect: EffectClass; delta: number }) {
  const label = effect === "shorter" ? "缩短" : effect === "longer" ? "增长" : "等长";
  return (
    <span className={`effect-badge ${effect}`}>
      {label} {delta > 0 ? "+" : ""}
      {delta}
    </span>
  );
}
export function MoveTag({ moveId, kind }: { moveId: number; kind: MoveKind }) {
  const label = kind === "inversion" ? "反演" : kind === "multiplication" ? "乘法" : "共轭";
  return (
    <span className={`move-tag kind-${kind}`}>
      {moveId}
      {label}
    </span>
  );
}

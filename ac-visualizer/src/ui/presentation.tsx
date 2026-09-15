import type { MoveCandidate } from "../application/move-candidates";
import {
  MOVES,
  invert,
  type Generator,
  type MoveId,
  type Presentation,
  type RelatorIndex,
  type Word,
} from "../domain/ac";
import { EffectBadge, GeneratorToken, MoveTag, TokenWord, generatorText } from "./primitives";

type CandidateEvents = { onPreview(id: MoveId | null): void; onApply(id: MoveId): void };
const accessible = (c: MoveCandidate) =>
  `move ${c.moveId}, ${MOVES[c.moveId]}, target r${c.targetRelator}, length ${c.lengthDelta >= 0 ? "+" : ""}${c.lengthDelta}, ${c.cancellationCount} cancellations`;
function CandidateButton({
  candidate: c,
  children,
  onPreview,
  onApply,
  className = "",
}: { candidate: MoveCandidate; children: React.ReactNode; className?: string } & CandidateEvents) {
  return (
    <button
      className={`candidate ${className}`}
      aria-label={accessible(c)}
      onMouseEnter={() => onPreview(c.moveId)}
      onMouseLeave={() => onPreview(null)}
      onFocus={() => onPreview(c.moveId)}
      onBlur={() => onPreview(null)}
      onClick={() => onApply(c.moveId)}
    >
      {children}
    </button>
  );
}
function CandidateTags({ candidate }: { candidate: MoveCandidate }) {
  return (
    <span className="candidate-tags">
      <MoveTag moveId={candidate.moveId} kind={candidate.kind} />
      {candidate.kind !== "inversion" && (
        <EffectBadge effect={candidate.effect} delta={candidate.lengthDelta} />
      )}
      {candidate.kind === "multiplication" && (
        <span
          className={`cancellation-badge ${candidate.cancellationCount > 0 ? "has-cancellations" : "no-cancellations"}`}
        >
          消去 {candidate.cancellationCount} 对
        </span>
      )}
    </span>
  );
}
function RemovedSlot({ dense = false, className = "" }: { dense?: boolean; className?: string }) {
  return (
    <span
      className={`generator-token removed-slot ${className} ${dense ? "dense" : ""}`}
      aria-label="removed token position"
    />
  );
}
type ConjugationSlot =
  Generator | "fill" | "removed" | { readonly value: Generator; readonly introduced: true };
function conjugationSlotRows(candidate: MoveCandidate) {
  const r = candidate.targetRelator;
  const trace = candidate.result.reduction[r];
  const before: ConjugationSlot[] = ["fill", ...candidate.result.before[r], "fill"];
  const unreduced: ConjugationSlot[] = trace.sourceTokens.map((token) =>
    token.source === "conjugator" ? { value: token.value, introduced: true } : token.value,
  );
  const after: ConjugationSlot[] = Array.from({ length: before.length }, () => "fill" as const);
  const resultIndexBySource = new Map(
    trace.survivingSourceIndices.map((sourceIndex, resultIndex) => [sourceIndex, resultIndex]),
  );
  trace.sourceTokens.forEach((token, sourceIndex) => {
    const resultIndex = resultIndexBySource.get(sourceIndex);
    if (resultIndex !== undefined)
      after[sourceIndex] =
        token.source === "conjugator"
          ? { value: candidate.result.after[r][resultIndex], introduced: true }
          : candidate.result.after[r][resultIndex];
    else if (token.source === "target") after[sourceIndex] = "removed";
  });
  return { before, unreduced, after };
}
function ConjugationPreviewWord({
  slots,
  dense = false,
}: {
  slots: readonly ConjugationSlot[];
  dense?: boolean;
}) {
  const edgeLimit = dense ? 7 : 9;
  const folded = slots.length > edgeLimit * 2;
  const shown: readonly (ConjugationSlot | "ellipsis")[] = folded
    ? [...slots.slice(0, edgeLimit), "ellipsis", ...slots.slice(-edgeLimit)]
    : slots;
  return (
    <span
      className={`conjugation-preview-word ${dense ? "dense" : ""} ${folded ? "folded" : "not-folded"}`}
      aria-label={`${
        slots
          .filter((value) => value !== "fill" && value !== "removed")
          .map((value) => (typeof value === "number" ? value : value.value))
          .map(generatorText)
          .join(" ") || "1"
      }`}
    >
      {shown.map((value, index) =>
        value === "ellipsis" ? (
          <span className={`generator-token token-ellipsis ${dense ? "dense" : ""}`} key="ellipsis">
            …
          </span>
        ) : value === "fill" ? (
          <span
            className={`generator-token conjugation-fill-slot ${dense ? "dense" : ""}`}
            aria-hidden="true"
            key={`fill-${index}`}
          />
        ) : value === "removed" ? (
          <RemovedSlot
            dense={dense}
            className="conjugation-removed-slot"
            key={`removed-${index}`}
          />
        ) : typeof value === "object" ? (
          <GeneratorToken
            key={`${index}-${value.value}`}
            value={value.value}
            state="introduced"
            dense={dense}
          />
        ) : (
          <GeneratorToken key={`${index}-${value}`} value={value} dense={dense} />
        ),
      )}
    </span>
  );
}
function BoundaryOperand({
  word,
  cancelling,
  side,
  introduced = false,
  dense = false,
}: {
  word: Word;
  cancelling: number;
  side: "join-target" | "join-appended";
  introduced?: boolean;
  dense?: boolean;
}) {
  const limit = 10;
  const nearBoundary = side === "join-target" ? word.slice(-limit) : word.slice(0, limit);
  const folded = word.length > limit;
  return (
    <span className={`boundary-operand ${side}`}>
      {folded && side === "join-target" && <span className="token-ellipsis">…</span>}
      {nearBoundary.map((value, index) => {
        const originalIndex =
          side === "join-target" ? word.length - nearBoundary.length + index : index;
        const isCancelling =
          side === "join-target"
            ? originalIndex >= word.length - cancelling
            : originalIndex < cancelling;
        return (
          <GeneratorToken
            key={originalIndex}
            value={value}
            dense={dense}
            state={isCancelling ? "cancelling" : introduced ? "introduced" : "normal"}
          />
        );
      })}
      {folded && side === "join-appended" && <span className="token-ellipsis">…</span>}
    </span>
  );
}
function BoundaryResult({
  candidate,
  dense = false,
}: {
  candidate: MoveCandidate;
  dense?: boolean;
}) {
  const r = candidate.targetRelator;
  const result = candidate.result.after[r];
  const trace = candidate.result.reduction[r];
  const joinIndex = candidate.result.before[r].length - candidate.boundaryCancellationCount;
  const limit = 10;
  const leftStart = Math.max(0, joinIndex - limit);
  const rightEnd = Math.min(result.length, joinIndex + limit);
  const left = result.slice(leftStart, joinIndex);
  const right = result.slice(joinIndex, rightEnd);
  const stateAt = (resultIndex: number) =>
    trace.sourceTokens[trace.survivingSourceIndices[resultIndex]]?.source === "target"
      ? "normal"
      : "introduced";
  const removed = Array.from({ length: candidate.boundaryCancellationCount });
  return (
    <span className="boundary-result">
      <span className="result-half left">
        {leftStart > 0 && <span className="token-ellipsis">…</span>}
        {left.map((value, index) => (
          <GeneratorToken
            key={leftStart + index}
            value={value}
            dense={dense}
            state={stateAt(leftStart + index)}
          />
        ))}
        {removed.map((_, index) => (
          <RemovedSlot
            dense={dense}
            className="multiplication-removed-slot"
            key={`left-${index}`}
          />
        ))}
      </span>
      <span className="result-half right">
        {removed.map((_, index) => (
          <RemovedSlot
            dense={dense}
            className="multiplication-removed-slot"
            key={`right-${index}`}
          />
        ))}
        {right.map((value, index) => (
          <GeneratorToken
            key={joinIndex + index}
            value={value}
            dense={dense}
            state={stateAt(joinIndex + index)}
          />
        ))}
        {rightEnd < result.length && <span className="token-ellipsis">…</span>}
      </span>
    </span>
  );
}
function MultiplicationJoin({
  candidate,
  dense = false,
}: {
  candidate: MoveCandidate;
  dense?: boolean;
}) {
  const r = candidate.targetRelator,
    other = r === 0 ? 1 : 0;
  const target = candidate.result.before[r];
  const appended = candidate.result.unreduced[r].slice(target.length);
  const topWord = r === 0 ? target : appended;
  const bottomWord = r === 1 ? target : appended;
  const inverseOther = candidate.moveId === 3 || candidate.moveId === 5;
  const topLabel = inverseOther && other === 0 ? "r₀⁻¹" : "r₀";
  const bottomLabel = inverseOther && other === 1 ? "r₁⁻¹" : "r₁";
  return (
    <div className={`multiplication-join ${dense ? "dense" : ""}`}>
      <span className="operand-label">{topLabel}</span>
      <BoundaryOperand
        word={topWord}
        cancelling={candidate.boundaryCancellationCount}
        side={r === 0 ? "join-target" : "join-appended"}
        introduced={r !== 0}
        dense={dense}
      />
      <span className="operand-label">{bottomLabel}</span>
      <BoundaryOperand
        word={bottomWord}
        cancelling={candidate.boundaryCancellationCount}
        side={r === 1 ? "join-target" : "join-appended"}
        introduced={r !== 1}
        dense={dense}
      />
      <span className="join-result-label">→ r{r}</span>
      <BoundaryResult candidate={candidate} dense={dense} />
      <span className="sr-only">other relator r{other} unchanged</span>
    </div>
  );
}
export function RingProjection({ word, relator }: { word: Word; relator: RelatorIndex }) {
  const n = Math.max(word.length, 1);
  return (
    <div className="ring-projection">
      <svg viewBox="0 0 180 180" role="img" aria-label={`r${relator} ring projection, fixed cut`}>
        <circle cx="90" cy="90" r="57" className="ring-track" />
        {word.map((value, i) => {
          const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
          return (
            <g key={i} transform={`translate(${90 + 57 * Math.cos(a)} ${90 + 57 * Math.sin(a)})`}>
              <path
                d={
                  Math.abs(value) === 1
                    ? "M-12-9H-4L0-5 4-9H12V9H4L0 5-4 9H-12Z"
                    : "M-12-9H-4L0-5 4-9H12V9H-12Z"
                }
                className={`ring-token g${Math.abs(value)} ${value < 0 ? "inverse" : "positive"}`}
              />
              <text>{generatorText(value)}</text>
            </g>
          );
        })}
        <path d="M82 20h16l-8 12z" className="ring-cut" />
        <text x="90" y="17" className="cut-label">
          cut
        </text>
      </svg>
    </div>
  );
}
export function RelatorSurface({
  relator,
  word,
  inverseCandidate,
  conjugationCandidates,
  ...events
}: {
  relator: RelatorIndex;
  word: Word;
  inverseCandidate: MoveCandidate;
  conjugationCandidates: readonly MoveCandidate[];
} & CandidateEvents) {
  return (
    <section className="relator-surface">
      <div className="word-row original-row">
        <div className="relator-heading">
          <h3>
            r<sub>{relator}</sub>
          </h3>
          <span>{word.length}</span>
        </div>
        <div className="linear-word" tabIndex={0} aria-label={`r${relator}, ${word.length} tokens`}>
          <TokenWord word={word} />
        </div>
      </div>
      <CandidateButton
        candidate={inverseCandidate}
        {...events}
        className="inversion-preview word-row"
      >
        <CandidateTags candidate={inverseCandidate} />
        <span className="inverse-word">
          <TokenWord word={invert(word)} />
        </span>
      </CandidateButton>
      <div className="conjugation-row">
        <div className="conjugation-controls">
          {conjugationCandidates.map((c) => (
            <CandidateButton key={c.moveId} candidate={c} {...events}>
              <CandidateTags candidate={c} />
              <small>
                {c.rotationInterpretation
                  ? `循环${c.rotationInterpretation.direction === "left" ? "左" : "右"}移`
                  : "普通共轭"}
              </small>
              <ConjugationPreviewWord slots={conjugationSlotRows(c).after} dense />
            </CandidateButton>
          ))}
        </div>
      </div>
    </section>
  );
}
export function MultiplicationCandidates({
  candidates,
  ...events
}: { candidates: readonly MoveCandidate[] } & CandidateEvents) {
  return (
    <section className="multiplication">
      <div className="operation-label">关系子乘法</div>
      <div className="multiplication-grid">
        {candidates.map((c) => {
          const r = c.targetRelator;
          return (
            <CandidateButton key={c.moveId} candidate={c} {...events}>
              <div className="multiplication-head">
                <CandidateTags candidate={c} />
                <b>{MOVES[c.moveId]}</b>
              </div>
              <div className="multiplication-stage">
                <MultiplicationJoin candidate={c} dense />
              </div>
            </CandidateButton>
          );
        })}
      </div>
    </section>
  );
}
export function MovePreview({ candidate }: { candidate: MoveCandidate }) {
  const r = candidate.targetRelator,
    trace = candidate.result.reduction[r],
    isLong =
      Math.max(
        candidate.result.before[r].length,
        candidate.result.unreduced[r].length,
        candidate.result.after[r].length,
      ) > 26;
  const conjugationRows =
    candidate.kind === "conjugation" ? conjugationSlotRows(candidate) : undefined;
  return (
    <aside
      className={`move-preview ${candidate.kind === "multiplication" ? "multiplication-preview" : "relator-preview"} ${isLong ? "wide-preview" : ""}`}
      aria-live="polite"
    >
      <div className="preview-title">
        <span>悬停预览</span>
        <CandidateTags candidate={candidate} />
        <b>{MOVES[candidate.moveId]}</b>
      </div>
      {candidate.kind === "multiplication" ? (
        <MultiplicationJoin candidate={candidate} />
      ) : candidate.kind === "conjugation" ? (
        <div className="preview-stage conjugation-preview-stage">
          <label>before</label>
          <ConjugationPreviewWord slots={conjugationRows!.before} />
          <label>unreduced</label>
          <ConjugationPreviewWord slots={conjugationRows!.unreduced} />
          <label>after</label>
          <ConjugationPreviewWord slots={conjugationRows!.after} />
        </div>
      ) : (
        <div className="preview-stage">
          <label>before</label>
          <TokenWord word={candidate.result.before[r]} compact />
          <label>unreduced</label>
          <TokenWord word={candidate.result.unreduced[r]} trace={trace} compact />
          <label>after</label>
          <TokenWord word={candidate.result.after[r]} compact />
        </div>
      )}
    </aside>
  );
}
export function PresentationWorkbench({
  state,
  candidates,
  hoverPreview,
  ringVisible,
  onPreview,
  onApply,
}: {
  state: Presentation;
  candidates: readonly MoveCandidate[];
  hoverPreview: MoveId | null;
  ringVisible: boolean;
} & CandidateEvents) {
  const active = candidates.find((c) => c.moveId === hoverPreview);
  return (
    <div className={`presentation-layout ${ringVisible ? "" : "rings-hidden"}`}>
      <div className="presentation-workbench">
        <RelatorSurface
          relator={0}
          word={state[0]}
          inverseCandidate={candidates[0]}
          conjugationCandidates={candidates.slice(6, 10)}
          onPreview={onPreview}
          onApply={onApply}
        />
        <MultiplicationCandidates
          candidates={candidates.slice(2, 6)}
          onPreview={onPreview}
          onApply={onApply}
        />
        <RelatorSurface
          relator={1}
          word={state[1]}
          inverseCandidate={candidates[1]}
          conjugationCandidates={candidates.slice(10, 14)}
          onPreview={onPreview}
          onApply={onApply}
        />
      </div>
      {ringVisible && (
        <aside className="rings-column">
          <RingProjection word={state[0]} relator={0} />
          <RingProjection word={state[1]} relator={1} />
        </aside>
      )}
      {active && <MovePreview candidate={active} />}
    </div>
  );
}

import { MOVES, totalLength } from "../domain/ac";
import { deriveMoveCandidate } from "../application/move-candidates";
import type { RouteStep } from "../application/route-session";
import { TokenWord } from "./primitives";
export function StepChecker({
  path,
  selectedId,
  onSelect,
  onClose,
}: {
  path: readonly RouteStep[];
  selectedId: string;
  onSelect(id: string): void;
  onClose(): void;
}) {
  const current = path.find((x) => x.id === selectedId) ?? path.at(-1)!;
  const parent = current.parentId ? path.find((x) => x.id === current.parentId) : undefined;
  const detail =
    parent && current.move != null ? deriveMoveCandidate(parent.state, current.move) : null;
  return (
    <div className="checker" role="dialog" aria-modal="true" aria-labelledby="checker-title">
      <button className="close" aria-label="关闭步骤检查器" onClick={onClose}>
        ×
      </button>
      <h3 id="checker-title">步骤检查器</h3>
      {detail ? (
        <div className="checker-detail">
          <h4>
            move {detail.moveId} · {detail.label}
          </h4>
          {(["before", "unreduced", "after"] as const).map((stage) => (
            <div key={stage}>
              <b>{stage}</b>
              <TokenWord
                word={detail.result[stage][detail.targetRelator]}
                trace={
                  stage === "unreduced" ? detail.result.reduction[detail.targetRelator] : undefined
                }
              />
            </div>
          ))}
        </div>
      ) : (
        <p>初态没有前一步。</p>
      )}
      <ol>
        {path.map((entry, i) => (
          <li key={entry.id} className={entry.id === selectedId ? "active" : ""}>
            <button onClick={() => onSelect(entry.id)}>
              <b>{i === 0 ? "初态" : `move ${entry.move}`}</b>
              <span>{i === 0 ? "—" : MOVES[entry.move!]}</span>
              <em>Σ {totalLength(entry.state)}</em>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

import { deriveMoveCandidates } from "../application/move-candidates";
import type { RouteStep } from "../application/route-session";
import { EffectBadge, MoveTag, TokenWord, generatorText } from "./primitives";
export function RouteList({
  nodes,
  selectedId,
  onSelect,
}: {
  nodes: readonly RouteStep[];
  selectedId: string;
  onSelect(id: string): void;
}) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (
    <section className="route-list">
      <div className="section-title">
        路线 <span>{nodes.length} nodes · 倒序</span>
      </div>
      {nodes.map((node) => {
        const parent = node.parentId ? byId.get(node.parentId) : undefined;
        const candidate =
          parent && node.move != null ? deriveMoveCandidates(parent.state)[node.move] : undefined;
        const formula = (word: (typeof node.state)[0]) =>
          word.length ? word.map(generatorText).join(" ") : "1";
        const title = `r₀: ${formula(node.state[0])}\nr₁: ${formula(node.state[1])}`;
        return (
          <button
            key={node.id}
            title={title}
            className={node.id === selectedId ? "active" : ""}
            onClick={() => onSelect(node.id)}
          >
            <span className="route-label">
              {candidate ? (
                <>
                  <MoveTag moveId={candidate.moveId} kind={candidate.kind} />
                  {candidate.kind !== "inversion" && (
                    <EffectBadge effect={candidate.effect} delta={candidate.lengthDelta} />
                  )}
                </>
              ) : (
                <>
                  <b>初态</b>
                  <small>
                    {node.state[0].length}+{node.state[1].length}
                  </small>
                </>
              )}
            </span>
            <span className="route-state">
              <TokenWord word={node.state[0]} compact dense />
              <TokenWord word={node.state[1]} compact dense />
            </span>
          </button>
        );
      })}
    </section>
  );
}

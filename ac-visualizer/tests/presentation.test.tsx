import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { deriveMoveCandidates } from "../src/application/move-candidates";
import { freeReduceWithTrace } from "../src/domain/ac";
import { PresentationWorkbench } from "../src/ui/presentation";
import { GeneratorToken, TokenWord } from "../src/ui/primitives";
describe("direct presentation controls", () => {
  it("gives every generator redundant classes and an accessible name", () => {
    const { container, rerender } = render(<GeneratorToken value={1} />);
    expect(screen.getByLabelText("x").className).toContain("g1");
    expect(screen.getByLabelText("x").className).toContain("positive");
    expect(screen.getByLabelText("x").className).toContain("normal");
    rerender(<GeneratorToken value={-2} />);
    expect(screen.getByLabelText("y inverse").className).toContain("g2");
    expect(screen.getByLabelText("y inverse").className).toContain("inverse");
    expect(container.querySelectorAll(".generator-token")).toHaveLength(1);
  });
  it("preserves original trace indices when a long word is compacted", () => {
    const word = [...Array(28).fill(1), 2, -2] as const;
    const trace = freeReduceWithTrace(word).trace;
    const { container } = render(<TokenWord word={word} trace={trace} compact />);
    expect(container.querySelector('[aria-label="y"]')?.className).toContain("cancelling");
    expect(container.querySelector('[aria-label="y inverse"]')?.className).toContain("cancelling");
  });
  it("previews on focus and applies once on click", () => {
    const preview = vi.fn(),
      apply = vi.fn();
    const state = [
        [1, 2],
        [-2, 1],
      ] as const,
      candidates = deriveMoveCandidates(state);
    render(
      <PresentationWorkbench
        state={state}
        candidates={candidates}
        hoverPreview={null}
        ringVisible={false}
        onPreview={preview}
        onApply={apply}
      />,
    );
    const control = screen.getByRole("button", { name: /^move 2,/ });
    expect(control.getAttribute("aria-label")).toContain("cancellations");
    fireEvent.focus(control);
    expect(preview).toHaveBeenCalledWith(2);
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(control);
    expect(apply).toHaveBeenCalledWith(2);
    expect(apply).toHaveBeenCalledTimes(1);
  });
  it("omits inversion length badges and labels multiplication cancellations", () => {
    const state = [
      [1, 2],
      [-2, 1],
    ] as const;
    const { container } = render(
      <PresentationWorkbench
        state={state}
        candidates={deriveMoveCandidates(state)}
        hoverPreview={2}
        ringVisible={false}
        onPreview={vi.fn()}
        onApply={vi.fn()}
      />,
    );
    expect(
      container.querySelector('[aria-label^="move 0,"] .candidate-tags .effect-badge'),
    ).toBeNull();
    expect(
      container.querySelector('[aria-label^="move 2,"] .candidate-tags .cancellation-badge')
        ?.textContent,
    ).toBe("消去 1 对");
    expect(container.querySelector(".move-preview .cancellation-badge")?.textContent).toBe(
      "消去 1 对",
    );
    const zeroBadge = container.querySelector(
      '[aria-label^="move 3,"] .candidate-tags .cancellation-badge',
    );
    expect(zeroBadge?.textContent).toBe("消去 0 对");
    expect(zeroBadge?.className).toContain("no-cancellations");
    expect(
      container.querySelector('[aria-label^="move 2,"] .candidate-tags .cancellation-badge')
        ?.className,
    ).toContain("has-cancellations");
  });
  it("expands long hover previews to the wide variant", () => {
    const state = [[...Array(27).fill(1)], [2]] as const;
    const candidates = deriveMoveCandidates(state);
    const { container } = render(
      <PresentationWorkbench
        state={state}
        candidates={candidates}
        hoverPreview={0}
        ringVisible={false}
        onPreview={vi.fn()}
        onApply={vi.fn()}
      />,
    );
    expect(container.querySelector(".move-preview")?.className).toContain("wide-preview");
  });
  it("folds both outer ends of a long multiplication result around its join", () => {
    const longX = Array.from({ length: 27 }, () => 1 as const);
    const longY = Array.from({ length: 27 }, () => 2 as const);
    const state = [longX, longY] as const;
    const candidates = deriveMoveCandidates(state);
    const { container } = render(
      <PresentationWorkbench
        state={state}
        candidates={candidates}
        hoverPreview={2}
        ringVisible={false}
        onPreview={vi.fn()}
        onApply={vi.fn()}
      />,
    );
    expect(
      container.querySelectorAll(".move-preview .boundary-result .token-ellipsis"),
    ).toHaveLength(2);
  });
  it("shows multiplication additions and boundary removals in both densities", () => {
    const state = [
      [1, 2],
      [-2, 1],
    ] as const;
    const { container } = render(
      <PresentationWorkbench
        state={state}
        candidates={deriveMoveCandidates(state)}
        hoverPreview={2}
        ringVisible={false}
        onPreview={vi.fn()}
        onApply={vi.fn()}
      />,
    );
    const compact = container.querySelector('.multiplication-grid [aria-label^="move 2,"]');
    const preview = container.querySelector(".move-preview .multiplication-join");
    for (const view of [compact, preview]) {
      expect(view?.querySelectorAll(".boundary-operand .cancelling")).toHaveLength(2);
      expect(view?.querySelectorAll(".boundary-operand .introduced")).toHaveLength(1);
      expect(view?.querySelectorAll(".boundary-result .introduced")).toHaveLength(1);
      expect(view?.querySelectorAll(".multiplication-removed-slot")).toHaveLength(2);
    }
    expect(compact?.querySelectorAll(".multiplication-removed-slot.dense")).toHaveLength(2);
  });
  it("folds the middle of long conjugation preview rows", () => {
    const state = [[...Array(27).fill(1)], [2]] as const;
    const candidates = deriveMoveCandidates(state);
    const { container } = render(
      <PresentationWorkbench
        state={state}
        candidates={candidates}
        hoverPreview={6}
        ringVisible={false}
        onPreview={vi.fn()}
        onApply={vi.fn()}
      />,
    );
    const rows = container.querySelectorAll(".move-preview .conjugation-preview-word");
    expect(rows).toHaveLength(3);
    expect(
      container.querySelectorAll(".move-preview .conjugation-preview-word .token-ellipsis"),
    ).toHaveLength(3);
    expect(rows[0].querySelectorAll(".conjugation-fill-slot")).toHaveLength(2);
    expect(rows[1].querySelectorAll(".conjugation-fill-slot")).toHaveLength(0);
    expect(rows[1].querySelectorAll(".generator-token.introduced")).toHaveLength(2);
    expect(rows[2].querySelectorAll(".conjugation-removed-slot")).toHaveLength(1);
    expect(rows[2].querySelectorAll(".generator-token.introduced")).toHaveLength(1);
    expect(rows[2].querySelectorAll(".conjugation-fill-slot")).toHaveLength(1);
    const compactResult = container.querySelector(
      '.conjugation-controls [aria-label^="move 6,"] .conjugation-preview-word',
    );
    expect(compactResult?.querySelectorAll(".generator-token.introduced.dense")).toHaveLength(1);
    expect(compactResult?.querySelectorAll(".conjugation-removed-slot.dense")).toHaveLength(1);
    expect(compactResult?.querySelectorAll(".conjugation-fill-slot.dense")).toHaveLength(1);
  });
  it("shows only net additions or removals in conjugation results", () => {
    const renderPreview = (word: readonly (1 | -1 | 2 | -2)[]) =>
      render(
        <PresentationWorkbench
          state={[word, [2]]}
          candidates={deriveMoveCandidates([word, [2]])}
          hoverPreview={6}
          ringVisible={false}
          onPreview={vi.fn()}
          onApply={vi.fn()}
        />,
      );
    const additions = renderPreview([2]).container.querySelector(
      ".move-preview .conjugation-preview-word:last-child",
    );
    expect(additions?.querySelectorAll(".introduced")).toHaveLength(2);
    expect(additions?.querySelectorAll(".conjugation-removed-slot")).toHaveLength(0);

    const removals = renderPreview([-1, 2, 1]).container.querySelector(
      ".move-preview .conjugation-preview-word:last-child",
    );
    expect(removals?.querySelectorAll(".introduced")).toHaveLength(0);
    expect(removals?.querySelectorAll(".conjugation-removed-slot")).toHaveLength(2);
  });
});

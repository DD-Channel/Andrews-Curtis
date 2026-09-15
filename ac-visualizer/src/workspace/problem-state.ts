import { type MoveId, type Presentation } from "../domain/ac";
import {
  addMove,
  createWorkspace,
  movesTo,
  pathTo,
  removeStep,
  restoreStep,
  type RouteNode,
  type Workspace,
} from "./model";

function moveId(value: unknown): MoveId {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 13)
    throw new RangeError(`bad move id: ${String(value)}`);
  return value as MoveId;
}

export class ProblemState {
  private constructor(
    readonly workspace: Workspace,
    readonly tailId: string,
    private readonly redoSteps: readonly RouteNode[] = [],
  ) {}

  static create(challengeId: string, initial: Presentation, name = challengeId) {
    const workspace = createWorkspace(challengeId, initial, name);
    return new ProblemState(workspace, workspace.rootId);
  }

  static fromMoves(
    challengeId: string,
    initial: Presentation,
    operations: readonly unknown[],
    name = challengeId,
  ) {
    let problem = ProblemState.create(challengeId, initial, name);
    for (const operation of operations) problem = problem.append(operation);
    return problem;
  }

  get viewedNode() {
    return this.workspace.nodes[this.workspace.selectedId];
  }

  get tailNode() {
    return this.workspace.nodes[this.tailId];
  }

  get nodes() {
    return pathTo(this.workspace, this.tailId);
  }

  get stepCount() {
    return this.nodes.length - 1;
  }

  get viewedPath() {
    return pathTo(this.workspace, this.workspace.selectedId);
  }

  get operations(): readonly MoveId[] {
    return movesTo(this.workspace, this.tailId).map(moveId);
  }

  get isViewingTail() {
    return this.workspace.selectedId === this.tailId;
  }

  get canUndo() {
    return this.tailId !== this.workspace.rootId;
  }

  get canRedo() {
    return this.redoSteps.length > 0;
  }

  stateAt(stepIndex: number): Presentation {
    if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > this.stepCount)
      throw new RangeError(`bad step index: ${String(stepIndex)}`);
    return this.nodes[stepIndex].state;
  }

  viewStep(stepIndex: number) {
    if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > this.stepCount)
      throw new RangeError(`bad step index: ${String(stepIndex)}`);
    return this.view(this.nodes[stepIndex].id);
  }

  view(nodeId: string) {
    if (!this.nodes.some((node) => node.id === nodeId))
      throw new RangeError("step is not in route");
    return new ProblemState({ ...this.workspace, selectedId: nodeId }, this.tailId, this.redoSteps);
  }

  append(operation: unknown) {
    if (!this.isViewingTail) throw new RangeError("cannot append while viewing route history");
    const workspace = addMove(this.workspace, moveId(operation));
    return new ProblemState(workspace, workspace.selectedId);
  }

  undo() {
    if (!this.canUndo) return this;
    const { workspace, step } = removeStep(this.workspace, this.tailId);
    return new ProblemState(workspace, workspace.selectedId, [step, ...this.redoSteps]);
  }

  redo() {
    const step = this.redoSteps[0];
    if (!step) return this;
    const workspace = restoreStep(this.workspace, step);
    return new ProblemState(workspace, step.id, this.redoSteps.slice(1));
  }
}

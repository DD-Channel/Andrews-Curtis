import type { CertificateLimits, CertificateResult } from "../domain/certificate";
import {
  formatCertificateTxt,
  parseCertificateTxt,
  validateCertificate,
} from "../domain/certificate";
import type { MoveId, Presentation } from "../domain/ac";
import { loadMostRecentWorkspace } from "../workspace/db";
import {
  loadCurrentSession,
  saveCurrentSession,
  type CurrentSession,
} from "../workspace/current-session";
import {
  addMove,
  createWorkspace,
  migrateWorkspace,
  movesTo,
  pathTo,
  removeStep,
  restoreStep,
  type RouteNode,
  type Workspace,
} from "../workspace/model";

export interface RouteStep {
  readonly id: string;
  readonly parentId: string | null;
  readonly move: MoveId | null;
  readonly state: Presentation;
  readonly depth: number;
  readonly work: number;
}

export interface RouteExport {
  readonly ok: boolean;
  readonly text?: string;
  readonly validation: CertificateResult;
}

function moveId(value: unknown): MoveId {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 13)
    throw new RangeError(`bad move id: ${String(value)}`);
  return value as MoveId;
}

function validateWorkspace(raw: unknown, challengeId: string): Workspace | null {
  try {
    const workspace = migrateWorkspace(raw as Workspace);
    if (workspace.challengeId !== challengeId || !workspace.nodes?.[workspace.rootId]) return null;
    pathTo(workspace, workspace.selectedId);
    return workspace;
  } catch {
    return null;
  }
}

export class RouteSession {
  private constructor(
    private readonly workspace: Workspace,
    private readonly tailId: string,
    private readonly redoSteps: readonly RouteNode[] = [],
  ) {}

  static create(challengeId: string, initial: Presentation, name = challengeId) {
    const workspace = createWorkspace(challengeId, initial, name);
    return new RouteSession(workspace, workspace.rootId);
  }

  static fromMoves(
    challengeId: string,
    initial: Presentation,
    operations: readonly unknown[],
    name = challengeId,
  ) {
    let session = RouteSession.create(challengeId, initial, name);
    for (const operation of operations) session = session.append(operation);
    return session;
  }

  static fromSnapshot(raw: unknown, challengeId: string) {
    const workspace = validateWorkspace(raw, challengeId);
    if (!workspace) return null;
    return new RouteSession(workspace, workspace.selectedId);
  }

  get challengeId() {
    return this.workspace.challengeId;
  }
  get name() {
    return this.workspace.name;
  }
  get viewedStep(): RouteStep {
    return this.workspace.nodes[this.workspace.selectedId] as RouteStep;
  }
  get tailStep(): RouteStep {
    return this.workspace.nodes[this.tailId] as RouteStep;
  }
  get route(): readonly RouteStep[] {
    return pathTo(this.workspace, this.tailId).map((node) => ({
      ...node,
      move: node.move as MoveId | null,
    }));
  }
  get viewedRoute(): readonly RouteStep[] {
    return pathTo(this.workspace, this.workspace.selectedId).map((node) => ({
      ...node,
      move: node.move as MoveId | null,
    }));
  }
  get stepCount() {
    return this.route.length - 1;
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
  get selectedStepId() {
    return this.workspace.selectedId;
  }

  stateAt(stepIndex: number): Presentation {
    if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > this.stepCount)
      throw new RangeError(`bad step index: ${String(stepIndex)}`);
    return this.route[stepIndex].state;
  }
  viewStep(stepIndex: number) {
    if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > this.stepCount)
      throw new RangeError(`bad step index: ${String(stepIndex)}`);
    return this.view(this.route[stepIndex].id);
  }
  view(stepId: string) {
    if (!this.route.some((step) => step.id === stepId))
      throw new RangeError("step is not in route");
    return new RouteSession({ ...this.workspace, selectedId: stepId }, this.tailId, this.redoSteps);
  }
  append(operation: unknown) {
    if (!this.isViewingTail) throw new RangeError("cannot append while viewing route history");
    const workspace = addMove(this.workspace, moveId(operation));
    return new RouteSession(workspace, workspace.selectedId);
  }
  undo() {
    if (!this.canUndo) return this;
    const { workspace, step } = removeStep(this.workspace, this.tailId);
    return new RouteSession(workspace, workspace.selectedId, [step, ...this.redoSteps]);
  }
  redo() {
    const step = this.redoSteps[0];
    if (!step) return this;
    const workspace = restoreStep(this.workspace, step);
    return new RouteSession(workspace, step.id, this.redoSteps.slice(1));
  }
  snapshot(): Workspace {
    return { ...this.workspace, selectedId: this.tailId };
  }
  saveSync(storage?: Storage) {
    return saveCurrentSession(
      {
        challengeId: this.challengeId,
        operations: [...this.operations],
        viewedStep: this.viewedRoute.length - 1,
      },
      storage,
    );
  }
  export(initial: Presentation, limits: CertificateLimits): RouteExport {
    const validation = validateCertificate(initial, this.operations, limits);
    return validation.ok
      ? {
          ok: true,
          validation,
          text: formatCertificateTxt(this.challengeId, this.operations, this.name),
        }
      : { ok: false, validation };
  }
}

export function restoreCompactSession(
  initial: Presentation,
  challengeId: string,
  cached: CurrentSession | null = loadCurrentSession(),
) {
  if (cached?.challengeId !== challengeId) return null;
  try {
    return RouteSession.fromMoves(
      challengeId,
      initial,
      cached.operations,
      `${challengeId} / restored`,
    ).viewStep(cached.viewedStep);
  } catch {
    return null;
  }
}

export async function restoreRecentSession(
  resolveInitial: (challengeId: string) => Presentation | undefined,
) {
  const raw = await loadMostRecentWorkspace();
  if (!raw) return null;
  const initial = resolveInitial(raw.challengeId);
  if (!initial) return null;
  const restored = RouteSession.fromSnapshot(raw, raw.challengeId);
  if (!restored || JSON.stringify(restored.stateAt(0)) !== JSON.stringify(initial)) return null;
  return restored;
}

export function importRouteTxt(
  text: string,
  challengeId: string,
  initial: Presentation,
): { session?: RouteSession; error?: string } {
  const parsed = parseCertificateTxt(text);
  if (!parsed.ok) return { error: `第 ${parsed.lineNumber ?? "?"} 行：${parsed.detail}` };
  const record = parsed.records.find((entry) => entry.challengeId === challengeId);
  if (!record || !Array.isArray(record.moves)) return { error: "文件中没有当前题目的路径" };
  try {
    return {
      session: RouteSession.fromMoves(
        challengeId,
        initial,
        record.moves,
        `${challengeId} / imported`,
      ),
    };
  } catch (error) {
    if (error instanceof RangeError) return { error: "导入路径只能包含 move 0–13" };
    throw error;
  }
}

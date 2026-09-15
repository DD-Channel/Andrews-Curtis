import { applyMove, stateKey, totalLength, type Presentation } from "../domain/ac";
export interface RouteNode {
  id: string;
  parentId: string | null;
  move: number | null;
  state: Presentation;
  depth: number;
  work: number;
  name?: string;
  note?: string;
  favorite?: boolean;
}
export interface Workspace {
  schemaVersion: 2;
  id: string;
  challengeId: string;
  name: string;
  rootId: string;
  selectedId: string;
  compareId: string | null;
  nodes: Record<string, RouteNode>;
  createdAt: string;
  updatedAt: string;
}
const id = () => crypto.randomUUID();
export function createWorkspace(
  challengeId: string,
  initial: Presentation,
  name = challengeId,
): Workspace {
  const root = id(),
    now = new Date().toISOString();
  return {
    schemaVersion: 2,
    id: id(),
    challengeId,
    name,
    rootId: root,
    selectedId: root,
    compareId: null,
    nodes: {
      [root]: {
        id: root,
        parentId: null,
        move: null,
        state: initial,
        depth: 0,
        work: totalLength(initial),
        name: "初态",
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}
export function addMove(ws: Workspace, move: number): Workspace {
  const parent = ws.nodes[ws.selectedId],
    state = applyMove(parent.state, move),
    nodeId = id(),
    node: RouteNode = {
      id: nodeId,
      parentId: parent.id,
      move,
      state,
      depth: parent.depth + 1,
      work: parent.work + totalLength(state),
    };
  return {
    ...ws,
    selectedId: nodeId,
    nodes: { ...ws.nodes, [nodeId]: node },
    updatedAt: new Date().toISOString(),
  };
}
export function addMoves(ws: Workspace, moves: readonly number[]) {
  const stepIds: string[] = [];
  let workspace = ws;
  for (const move of moves) {
    workspace = addMove(workspace, move);
    stepIds.push(workspace.selectedId);
  }
  return { workspace, stepIds };
}
export function removeStep(ws: Workspace, nodeId: string) {
  const node = ws.nodes[nodeId];
  if (!node || node.parentId === null) throw new RangeError("cannot remove root or missing step");
  if (Object.values(ws.nodes).some((candidate) => candidate.parentId === nodeId))
    throw new RangeError("cannot remove a step with children");
  const { [nodeId]: removed, ...nodes } = ws.nodes;
  return {
    workspace: {
      ...ws,
      nodes,
      selectedId: node.parentId,
      updatedAt: new Date().toISOString(),
    },
    step: removed,
  };
}
export function restoreStep(ws: Workspace, step: RouteNode): Workspace {
  if (ws.nodes[step.id] || !step.parentId || !ws.nodes[step.parentId])
    throw new RangeError("cannot restore step without its parent");
  return {
    ...ws,
    nodes: { ...ws.nodes, [step.id]: step },
    selectedId: step.id,
    updatedAt: new Date().toISOString(),
  };
}
export function pathTo(ws: Workspace, nodeId = ws.selectedId) {
  const nodes: RouteNode[] = [];
  let node = ws.nodes[nodeId];
  while (node) {
    nodes.push(node);
    node = node.parentId ? ws.nodes[node.parentId] : (undefined as never);
  }
  return nodes.reverse();
}
export const movesTo = (ws: Workspace, nodeId = ws.selectedId) =>
  pathTo(ws, nodeId)
    .slice(1)
    .map((n) => n.move!);
export function duplicateIds(ws: Workspace, nodeId = ws.selectedId) {
  const key = stateKey(ws.nodes[nodeId].state);
  return Object.values(ws.nodes)
    .filter((n) => n.id !== nodeId && stateKey(n.state) === key)
    .map((n) => n.id);
}
export function migrateWorkspace(raw: any): Workspace {
  if (raw.schemaVersion === 2) return raw;
  if (raw.schemaVersion === 1)
    return { ...raw, schemaVersion: 2, compareId: raw.compareId ?? null };
  throw new Error("Unsupported workspace schema");
}

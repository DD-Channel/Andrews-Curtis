import Dexie, { type EntityTable } from "dexie";
import { migrateWorkspace, type Workspace } from "./model";
class WorkspaceDB extends Dexie {
  workspaces!: EntityTable<Workspace, "id">;
  constructor() {
    super("acc-route-workbench");
    this.version(1).stores({ workspaces: "id,challengeId,updatedAt" });
    this.version(2)
      .stores({ workspaces: "id,challengeId,updatedAt" })
      .upgrade((tx) =>
        tx
          .table("workspaces")
          .toCollection()
          .modify((x) => Object.assign(x, migrateWorkspace(x))),
      );
  }
}
export const db = new WorkspaceDB();
export const saveWorkspace = (workspace: Workspace) => db.workspaces.put(workspace);
export const loadWorkspace = (id: string) => db.workspaces.get(id);
export const loadMostRecentWorkspace = () => db.workspaces.orderBy("updatedAt").last();

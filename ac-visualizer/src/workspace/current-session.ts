import type { MoveId } from "../domain/ac";

const STORAGE_KEY = "acc-current-session";

export interface CurrentSession {
  version: 1;
  challengeId: string;
  operations: MoveId[];
  viewedStep: number;
}

function isMove(value: unknown): value is MoveId {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 13;
}

export function loadCurrentSession(storage: Storage = localStorage): CurrentSession | null {
  try {
    const raw: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (
      !raw ||
      typeof raw !== "object" ||
      (raw as CurrentSession).version !== 1 ||
      typeof (raw as CurrentSession).challengeId !== "string" ||
      !(raw as CurrentSession).challengeId ||
      !Array.isArray((raw as CurrentSession).operations) ||
      !(raw as CurrentSession).operations.every(isMove) ||
      !Number.isInteger((raw as CurrentSession).viewedStep) ||
      (raw as CurrentSession).viewedStep < 0 ||
      (raw as CurrentSession).viewedStep > (raw as CurrentSession).operations.length
    )
      return null;
    return raw as CurrentSession;
  } catch {
    return null;
  }
}

export function saveCurrentSession(
  session: Omit<CurrentSession, "version">,
  storage: Storage = localStorage,
) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, ...session }));
    return true;
  } catch {
    return false;
  }
}

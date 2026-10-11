import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";

type DeleteSnapshot = {
  transaction: TransactionSummaryResponse;
  returnTo?: string;
  message?: string;
  requestId?: string;
};

type DeletePhase = { phase: "ready" | "deleting" | "needs-read" | "reading" | "gone" };
export type DeleteDialogState = DeleteSnapshot & DeletePhase;

type LiveUndoCapability = { kind: "live"; token: string };
type ExpiredUndoCapability = { kind: "expired" };
type UndoCapability = LiveUndoCapability | ExpiredUndoCapability;
type UndoIdentity = { id: string; summary: string; expires: number; version: number; capability: UndoCapability };
type ReadyUndoPhase = { phase: "ready"; failure?: string };
type PendingUndoPhase = { phase: "undoing" | "reading"; failure?: undefined };
type RecoveryUndoPhase = { phase: "needs-read"; failure: string };
export type UndoEntry = UndoIdentity & (ReadyUndoPhase | PendingUndoPhase | RecoveryUndoPhase);
export type UndoPhase = UndoEntry["phase"];

function currentCapability(entry: UndoEntry, instant: number): UndoCapability {
  return instant >= entry.expires ? { kind: "expired" } : entry.capability;
}

export function expireUndo(entry: UndoEntry, instant: number): UndoEntry | undefined {
  if (instant < entry.expires) return entry;
  switch (entry.phase) {
    case "ready": return undefined;
    case "undoing":
    case "reading":
    case "needs-read": return { ...entry, capability: { kind: "expired" } };
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

export function settleUndo(entry: UndoEntry, phase: "ready" | "needs-read", failure: string, instant: number): UndoEntry {
  const { id, summary, expires, version } = entry;
  return { id, summary, expires, version, capability: currentCapability(entry, instant), phase, failure };
}

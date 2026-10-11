import { expect, it } from "vitest";
import { expireUndo, settleUndo, type UndoEntry } from "./lifecycle-state";

const ready: UndoEntry = { id: "transaction", summary: "summary", version: 1, expires: 10000, phase: "ready", capability: { kind: "live", token: "capability" } };

it("removes an idle capability at its existing deadline", () => {
  expect(expireUndo(ready, 9999)).toBe(ready);
  expect(expireUndo(ready, 10000)).toBeUndefined();
});

it.each(["undoing", "reading", "needs-read"] as const)("erases the token but retains %s work after expiry", (phase) => {
  const entry: UndoEntry = phase === "needs-read" ? { ...ready, phase, failure: "unknown" } : { ...ready, phase, failure: undefined };
  const expired = expireUndo(entry, 10000);
  expect(expired).toEqual({ ...entry, capability: { kind: "expired" } });
  expect(expired?.capability).not.toHaveProperty("token");
  expect(expired && expireUndo(expired, 11000)).toEqual(expired);
});

it("settles a late unknown result from current state without resurrecting an expired token", () => {
  const expired: UndoEntry = { ...ready, phase: "undoing", failure: undefined, capability: { kind: "expired" } };
  const recovery = settleUndo(expired, "needs-read", "read latest", 11000);
  expect(recovery).toEqual({ ...ready, phase: "needs-read", failure: "read latest", capability: { kind: "expired" } });
  expect(settleUndo(recovery, "needs-read", "read failed", 12000).capability).not.toHaveProperty("token");
  const knownFailure = settleUndo(expired, "ready", "rejected", 11000);
  expect(knownFailure.capability).not.toHaveProperty("token");
  expect(expireUndo(knownFailure, 11250)).toBeUndefined();
});

"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { isAPIError } from "@/lib/api/error";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import type { AccountSummaryResponse, ReconcileAccountRequest } from "@/lib/api/generated/ledger";
import { readBrowserAccounts } from "@/features/accounts/client";
import { useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import type { TransactionSnapshot } from "@/features/transactions/lifecycle/transaction-read-state";
import { classifyTransactionFailure } from "@/features/transactions/model/transaction-failure";
import { reconcileAccount, type ReconciliationResult } from "./api";
import type { ReconciliationDraft } from "./schema";

type Failure = ReturnType<typeof classifyTransactionFailure>;
type Option = { id: string; name: string };
export type ReconciliationSubmission = { accountId: string; command: Readonly<ReconcileAccountRequest>; rawDraft: ReconciliationDraft; options: readonly Option[] };
type IntentKey = { key: string };
type Submitted = ReconciliationSubmission & IntentKey;
type Idle = { kind: "idle" };
type Pending = { kind: "pending"; submitted: Submitted };
type Unresolved = { kind: "unresolved"; submitted: Submitted; failure: Failure };
type Rejected = { kind: "rejected"; submitted: Submitted; failure: Failure };
type ReadLoading = { kind: "loading" };
type ReadFailed = { kind: "failed" };
type ReadReady = { kind: "ready"; snapshot: TransactionSnapshot<AccountSummaryResponse[]> };
type SavedReads = ReadLoading | ReadFailed | ReadReady;
type Saved = { kind: "saved"; submitted: Submitted; result: ReconciliationResult; reads: SavedReads };
export type ReconciliationState = Idle | Pending | Unresolved | Rejected | Saved;
type Controller = { state: ReconciliationState; submit: (value: ReconciliationSubmission) => Promise<void>; retry: () => Promise<void>; retryReads: () => Promise<void>; startNew: () => void };
type ProviderProps = { children: ReactNode; create?: typeof reconcileAccount; read?: typeof readBrowserAccounts };
const Context = createContext<Controller | undefined>(undefined);

export function ReconciliationProvider({ children, create = reconcileAccount, read = readBrowserAccounts }: ProviderProps) {
  const lifecycle = useTransactionLifecycle();
  const confirmedChange = lifecycle?.confirmedChange, refreshViews = lifecycle?.refreshViews, reconcile = lifecycle?.reconcile, currentSnapshot = lifecycle?.currentSnapshot;
  const [state, setState] = useState<ReconciliationState>({ kind: "idle" });
  const current = useRef(state), generation = useRef(0), readGeneration = useRef(0), ended = useRef(false);
  const update = useCallback((next: ReconciliationState) => { current.current = next; setState(next); }, []);
  useEffect(() => {
    ended.current = false;
    const reset = () => { generation.current++; readGeneration.current++; ended.current = true; update({ kind: "idle" }); };
    const unsubscribe = subscribeBrowserSessionReset(reset);
    return () => { unsubscribe(); reset(); };
  }, [update]);
  const repair = useCallback(async (submitted: Submitted, epoch: number, invalidation?: Promise<void>) => {
    const attempt = ++readGeneration.current;
    const active = () => epoch === generation.current && attempt === readGeneration.current && !ended.current && current.current.kind === "saved" && current.current.submitted === submitted;
    const existing = current.current;
    if (existing.kind !== "saved" || !active()) return;
    update({ ...existing, reads: { kind: "loading" } });
    try {
      await (invalidation ?? refreshViews?.());
      if (!active()) return;
      let accepted: TransactionSnapshot<AccountSummaryResponse[]> | undefined;
      if (reconcile) await reconcile({ signal: new AbortController().signal, read, commit: (snapshot) => { accepted = snapshot; } });
      else accepted = { kind: "initial", value: await read() };
      if (!active()) return;
      const saved = current.current;
      if (saved.kind === "saved" && accepted && (!currentSnapshot || currentSnapshot(accepted) !== undefined)) update({ ...saved, reads: { kind: "ready", snapshot: accepted } });
    } catch {
      if (!active()) return;
      const saved = current.current;
      if (saved.kind === "saved") update({ ...saved, reads: { kind: "failed" } });
    }
  }, [read, reconcile, refreshViews, currentSnapshot, update]);
  const attempt = useCallback(async (submitted: Submitted, resolving: boolean) => {
    const epoch = generation.current;
    update({ kind: "pending", submitted });
    try {
      const result = await create(submitted.accountId, submitted.command, submitted.key);
      if (epoch !== generation.current || ended.current) return;
      update({ kind: "saved", submitted, result, reads: { kind: "loading" } });
      const invalidation = confirmedChange?.();
      await repair(submitted, epoch, invalidation);
    } catch (error) {
      if (epoch !== generation.current || ended.current) return;
      const failure = classifyTransactionFailure(error, resolving || isAPIError(error) && error.kind === "http" && error.status === 408);
      update({ kind: failure.kind === "validation" || failure.kind === "rejected" ? "rejected" : "unresolved", submitted, failure });
    }
  }, [create, confirmedChange, repair, update]);
  const submit = useCallback(async (value: ReconciliationSubmission) => {
    if (ended.current || current.current.kind !== "idle" && current.current.kind !== "rejected") return;
    generation.current++;
    await attempt({ ...value, command: Object.freeze({ ...value.command }), rawDraft: Object.freeze({ ...value.rawDraft }), options: Object.freeze(value.options.map((option) => Object.freeze({ ...option }))), key: crypto.randomUUID() }, false);
  }, [attempt]);
  const retry = useCallback(async () => { if (!ended.current && current.current.kind === "unresolved") await attempt(current.current.submitted, true); }, [attempt]);
  const retryReads = useCallback(async () => { if (current.current.kind === "saved") await repair(current.current.submitted, generation.current); }, [repair]);
  const startNew = useCallback(() => { if (!ended.current && current.current.kind === "saved") { generation.current++; readGeneration.current++; update({ kind: "idle" }); } }, [update]);
  const uncertain = state.kind === "pending" || state.kind === "unresolved";
  useEffect(() => {
    if (!uncertain) return;
    const warn = (event: BeforeUnloadEvent) => { if (current.current.kind === "pending" || current.current.kind === "unresolved") event.preventDefault(); };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [uncertain]);
  const visible = state.kind === "saved" && state.reads.kind === "ready" && currentSnapshot && currentSnapshot(state.reads.snapshot) === undefined
    ? { ...state, reads: { kind: "loading" as const } } : state;
  return <Context value={{ state: visible, submit, retry, retryReads, startNew }}>{children}</Context>;
}
export function useReconciliation() { const value = useContext(Context); if (!value) throw new Error("ReconciliationProvider is required"); return value; }

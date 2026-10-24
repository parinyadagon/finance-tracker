"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import type { TransactionSnapshot } from "@/features/transactions/lifecycle/transaction-read-state";

export type TransactionViewsStatus = "ready" | "loading" | "error";
type Loading = { kind: "loading" };
type Failed = { kind: "failed" };
type Ready<Value> = { kind: "ready"; value: Value };
export type AdmittedRead<Value> = Loading | Failed | Ready<Value>;
type TransactionViewsArgs<Views> = { initialViews: Views; read: () => Promise<Views> };

export function useTransactionViews<Views>({ initialViews, read }: TransactionViewsArgs<Views>) {
  const lifecycle = useTransactionLifecycle();
  const revision = lifecycle?.revision ?? 0;
  const reconcile = lifecycle?.reconcile;
  const [snapshot, setSnapshot] = useState<TransactionSnapshot<Views>>({ kind: "initial", value: initialViews });
  const [status, setStatus] = useState<"ready" | "loading" | "failed">("ready");
  const activeRead = useRef<AbortController | undefined>(undefined);
  const reload = useCallback(async (): Promise<Views | undefined> => {
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    setStatus("loading");
    let accepted: Views | undefined;
    try {
      if (reconcile) {
        await reconcile({ signal: controller.signal, read, commit: (next) => { accepted = next.value; setSnapshot(next); setStatus("ready"); } });
      } else {
        const value = await read();
        if (!controller.signal.aborted) { accepted = value; setSnapshot({ kind: "initial", value }); setStatus("ready"); }
      }
      return accepted;
    } catch (error) {
      if (!controller.signal.aborted) { setStatus("failed"); throw error; }
    }
  }, [read, reconcile]);
  useEffect(() => {
    let mounted = true;
    if (revision > 0) void Promise.resolve().then(() => { if (mounted) return reload(); }).catch(() => {});
    return () => { mounted = false; activeRead.current?.abort(); };
  }, [revision, reload]);
  const current = lifecycle ? lifecycle.currentSnapshot(snapshot) : snapshot.value;
  const state: AdmittedRead<Views> = status === "failed" ? { kind: "failed" }
    : status === "loading" || current === undefined ? { kind: "loading" } : { kind: "ready", value: current };
  return { state, reload };
}

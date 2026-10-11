"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import type { TransactionSnapshot } from "@/features/transactions/lifecycle/transaction-read-state";

export type TransactionViewsStatus = "ready" | "loading" | "error";
type TransactionViewsArgs<Views> = { initialViews: Views; read: () => Promise<Views> };

export function useTransactionViews<Views>({ initialViews, read }: TransactionViewsArgs<Views>) {
  const lifecycle = useTransactionLifecycle();
  const revision = lifecycle?.revision ?? 0;
  const reconcile = lifecycle?.reconcile;
  const [snapshot, setSnapshot] = useState<TransactionSnapshot<Views>>({ kind: "initial", value: initialViews });
  const [status, setStatus] = useState<TransactionViewsStatus>("ready");
  const activeRead = useRef<AbortController | undefined>(undefined);
  const reload = useCallback(async () => {
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    setStatus("loading");
    try {
      if (reconcile) {
        await reconcile({ signal: controller.signal, read, commit: (next) => { setSnapshot(next); setStatus("ready"); } });
      } else {
        const value = await read();
        if (!controller.signal.aborted) { setSnapshot({ kind: "initial", value }); setStatus("ready"); }
      }
    } catch (error) {
      if (!controller.signal.aborted) { setStatus("error"); throw error; }
    }
  }, [read, reconcile]);
  useEffect(() => {
    let mounted = true;
    if (revision > 0) void Promise.resolve().then(() => { if (mounted) return reload(); }).catch(() => {});
    return () => { mounted = false; activeRead.current?.abort(); };
  }, [revision, reload]);
  const current = lifecycle ? lifecycle.currentSnapshot(snapshot) : snapshot.value;
  return { views: snapshot.value, status: current === undefined && status === "ready" ? "loading" : status, reload };
}

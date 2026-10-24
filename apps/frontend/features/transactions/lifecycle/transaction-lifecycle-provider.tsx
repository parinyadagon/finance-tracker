"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast, Toaster } from "@/components/ui/toast";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";
import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { readTransactionDetail } from "@/features/transactions/api/browser";
import { deleteTransaction, undoTransaction } from "@/features/transactions/api/lifecycle";
import { invalidateTransactionViews } from "@/features/transactions/api/revalidate";
import { transactionReturnTo } from "@/features/transactions/edit/navigation";
import { formatTransactionMoney } from "@/features/transactions/recent/presentation";
import { TransactionDeleteView } from "./transaction-delete-view";
import { UndoNotificationView } from "./undo-notification-view";
import { expireUndo, settleUndo, type DeleteDialogState, type UndoEntry } from "./lifecycle-state";

import { createTransactionReadState } from "./transaction-read-state";

type ReadState = ReturnType<typeof createTransactionReadState>;
type Controller = { confirmedChange: () => Promise<void>; refreshViews: () => Promise<void>; revision: number; deletedIDs: ReadonlySet<string>; reconcile: ReadState["reconcile"]; currentSnapshot: ReadState["current"]; requestDelete: (item: TransactionSummaryResponse, returnTo?: string) => void };
const Context = createContext<Controller | undefined>(undefined);
export function useTransactionLifecycle() { return useContext(Context); }
const monotonicNow = () => performance.now();
const noticeID = (id: string) => `ft14-undo-${id}`;
const unknownMutation = (error: unknown) => !isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408;

type TransactionLifecycleProviderProps = {
  children: ReactNode; remove?: typeof deleteTransaction; restore?: typeof undoTransaction; read?: typeof readTransactionDetail; invalidate?: () => Promise<void>; clock?: () => number;
};

export function TransactionLifecycleProvider({ children, remove = deleteTransaction, restore = undoTransaction, read = readTransactionDetail, invalidate = invalidateTransactionViews, clock = monotonicNow }: TransactionLifecycleProviderProps) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DeleteDialogState>();
  const [entries, setEntries] = useState<UndoEntry[]>([]);
  const [revision, setRevision] = useState(0);
  const [reads] = useState(createTransactionReadState);
  const [deletedIDs, setDeletedIDs] = useState(reads.deletedIDs);
  const reconcile = useCallback<ReadState["reconcile"]>(async (args) => {
    const outcome = await reads.reconcile(args);
    if (outcome === "accepted") setDeletedIDs(reads.deletedIDs);
    return outcome;
  }, [reads]);
  const [now, setNow] = useState(clock);
  const liveDialog = useRef(dialog);
  const epoch = useRef(0);
  const ended = useRef(false);
  const deleteLock = useRef(false);
  const undoLocks = useRef(new Set<string>());
  const aborts = useRef(new Set<AbortController>());
  const sourceFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => { liveDialog.current = dialog; }, [dialog]);

  useEffect(() => {
    ended.current = false; reads.activate();
    const reset = () => {
      epoch.current++; ended.current = true; reads.end(); deleteLock.current = false; undoLocks.current.clear();
      for (const controller of aborts.current) controller.abort();
      aborts.current.clear();
      toast.close("ft14-refresh"); setDialog(undefined); setEntries([]); setDeletedIDs(reads.deletedIDs);
    };
    const unsubscribe = subscribeBrowserSessionReset(reset);
    return () => { unsubscribe(); reset(); };
  }, [reads]);

  useEffect(() => {
    if (entries.length === 0) return;
    const timer = setInterval(() => {
      const instant = clock(); setNow(instant);
      setEntries((items) => items.flatMap((item) => {
        const next = expireUndo(item, instant);
        return next ? [next] : [];
      }));
    }, 250);
    return () => clearInterval(timer);
  }, [entries.length, clock]);

  const refreshViews = useCallback(async () => {
    const generation = epoch.current;
    if (ended.current) return;
    await invalidate();
    if (generation === epoch.current && !ended.current) router.refresh();
  }, [invalidate, router]);
  const confirmedChange = useCallback(() => {
    if (ended.current) return Promise.resolve();
    reads.invalidated(); setRevision(reads.revision);
    return refreshViews();
  }, [reads, refreshViews]);

  async function refresh(generation: number, returnTo?: string, id?: string) {
    if (generation !== epoch.current || ended.current) return;
    invalidateRead();
    try {
      await invalidate();
      if (generation !== epoch.current) return;
      toast.close("ft14-refresh");
      if (returnTo && id && window.location.pathname === `/transactions/${id}/edit`) router.replace(transactionReturnTo(returnTo));
      router.refresh();
    } catch {
      if (generation === epoch.current) toast.add({ title: "เปลี่ยนข้อมูลสำเร็จ แต่โหลดข้อมูลล่าสุดไม่ได้", type: "error", id: "ft14-refresh", timeout: 0, actionProps: { children: "โหลดอีกครั้ง", onClick: () => { void refresh(generation, returnTo, id); } } });
    }
  }

  function changeEntry(id: string, change: (item: UndoEntry) => UndoEntry) { setEntries((items) => items.map((item) => item.id === id ? change(item) : item)); }
  function removeEntry(id: string) { setEntries((items) => items.filter((item) => item.id !== id)); }
  function restoredEntry(id: string) { removeEntry(id); reads.restored(id); setDeletedIDs(reads.deletedIDs); setRevision(reads.revision); }
  function invalidateRead() { reads.invalidated(); setRevision(reads.revision); }

  async function attemptUndo(entry: UndoEntry, operation: "undo" | "read") {
    if (ended.current || undoLocks.current.has(entry.id)) return;
    if (operation === "read" ? entry.phase !== "needs-read" : entry.phase !== "ready") return;
    if (operation === "undo" && (clock() >= entry.expires || entry.capability.kind === "expired")) { removeEntry(entry.id); return; }
    undoLocks.current.add(entry.id);
    changeEntry(entry.id, (item) => ({ ...item, phase: operation === "read" ? "reading" : "undoing", failure: undefined }));
    const generation = epoch.current, controller = new AbortController(); aborts.current.add(controller);
    try {
      if (operation === "read") {
        try {
          const latest = await read(entry.id, controller.signal);
          if (generation !== epoch.current) return;
          if (latest.version >= entry.version + 2) { restoredEntry(entry.id); toast.add({ title: "ตรวจแล้วรายการกลับมาใช้งานได้", type: "success" }); void refresh(generation); return; }
          throw new Error("unexpected active version");
        } catch (error) {
          if (generation !== epoch.current) return;
          if (isAPIError(error) && error.kind === "http" && error.status === 404) {
            if (clock() < entry.expires) { changeEntry(entry.id, (item) => settleUndo(item, "ready", "รายการยังไม่กลับมา สามารถลอง Undo อีกครั้งได้", clock())); void refresh(generation); }
            else { removeEntry(entry.id); toast.add({ title: "ไม่พบรายการที่ใช้งานได้ และช่วง Undo สิ้นสุดแล้ว", type: "info" }); void refresh(generation); }
            return;
          }
          throw error;
        }
      }
      if (entry.capability.kind !== "live") return;
      const latest = await restore(entry.capability.token, controller.signal);
      if (generation !== epoch.current) return;
      if (latest.id !== entry.id || latest.version !== entry.version + 2) throw new Error("unexpected restored representation");
      restoredEntry(entry.id); toast.add({ title: "Undo สำเร็จ", type: "success" }); void refresh(generation);
    } catch (error) {
      if (generation !== epoch.current) return;
      if (isAPIError(error) && error.kind === "http" && error.status === 410) { removeEntry(entry.id); toast.add({ title: "Undo ใช้ไม่ได้แล้ว กรุณาตรวจรายการล่าสุด", type: "info" }); void refresh(generation); }
      else {
        const needsRead = operation === "read" || unknownMutation(error);
        changeEntry(entry.id, (item) => settleUndo(item, needsRead ? "needs-read" : "ready", needsRead ? "ยังยืนยันผล Undo ไม่ได้ กรุณาตรวจข้อมูลล่าสุดก่อนส่งอีกครั้ง" : presentAPIError(error).message, clock()));
      }
    } finally { aborts.current.delete(controller); if (generation === epoch.current) undoLocks.current.delete(entry.id); }
  }

  async function confirmDelete() {
    const current = liveDialog.current;
    if (current?.phase !== "ready" || deleteLock.current || ended.current) return;
    deleteLock.current = true; setDialog({ ...current, phase: "deleting", message: undefined });
    const generation = epoch.current, controller = new AbortController(); aborts.current.add(controller);
    try {
      const deleted = await remove(current.transaction.id, current.transaction.version, controller.signal);
      if (generation !== epoch.current) return;
      const instant = clock(); setNow(instant);
      const item = current.transaction;
      const summary = `${item.categoryName ?? "ไม่มีหมวดหมู่"} · ${formatTransactionMoney(item.amountMinor)}${item.note ? ` · ${item.note}` : ""}`;
      setEntries((items) => [...items.filter((entry) => entry.id !== item.id), { id: item.id, summary, phase: "ready", capability: { kind: "live", token: deleted.undoToken }, expires: instant + Math.max(0, Math.min(10000, Date.parse(deleted.undoExpiresAt) - Date.parse(deleted.serverTime))), version: item.version }]);
      reads.deleted(current.transaction.id); setDeletedIDs(reads.deletedIDs); setRevision(reads.revision);
      setDialog(undefined); void refresh(generation, current.returnTo, current.transaction.id);
    } catch (error) {
      if (generation !== epoch.current) return;
      const conflict = isAPIError(error) && error.kind === "http" && error.status === 409;
      const gone = isAPIError(error) && error.kind === "http" && error.status === 404;
      if (gone) void refresh(generation);
      const failure = presentAPIError(error);
      setDialog({ ...current, phase: gone ? "gone" : conflict || unknownMutation(error) ? "needs-read" : "ready", requestId: failure.requestId,
        message: gone ? "ไม่พบรายการที่ใช้งานได้ กรุณาตรวจรายการล่าสุด" : conflict ? "ข้อมูลถูกแก้จากอุปกรณ์อื่น โหลดรายการล่าสุดและยืนยันใหม่ก่อนลบ" : unknownMutation(error) ? "ยังยืนยันผลการลบไม่ได้ กรุณาโหลดข้อมูลล่าสุดก่อนส่งอีกครั้ง" : failure.message });
    } finally { aborts.current.delete(controller); if (generation === epoch.current) deleteLock.current = false; }
  }

  async function readLatest() {
    const current = liveDialog.current;
    if (current?.phase !== "needs-read" || deleteLock.current || ended.current) return;
    deleteLock.current = true; setDialog({ ...current, phase: "reading" });
    const generation = epoch.current, controller = new AbortController(); aborts.current.add(controller);
    try {
      const latest = await read(current.transaction.id, controller.signal);
      if (generation === epoch.current) setDialog({ phase: "ready", transaction: latest, returnTo: current.returnTo, message: "โหลดข้อมูลล่าสุดแล้ว กรุณาตรวจรายการและยืนยันลบอีกครั้ง" });
    } catch (error) {
      if (generation !== epoch.current) return;
      const gone = isAPIError(error) && error.kind === "http" && error.status === 404;
      setDialog({ ...current, phase: gone ? "gone" : "needs-read", message: gone ? "รายการนี้ถูกลบหรือไม่สามารถเข้าถึงได้ หากไม่ได้รับ Undo token จะกู้ Undo จากคำขอนี้ไม่ได้" : "โหลดข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านอีกครั้ง" });
      if (gone) void refresh(generation);
    } finally { aborts.current.delete(controller); if (generation === epoch.current) deleteLock.current = false; }
  }

  const controller: Controller = { confirmedChange, refreshViews, revision, deletedIDs, reconcile, currentSnapshot: reads.current, requestDelete: (transaction, returnTo) => {
    if (ended.current || deleteLock.current || liveDialog.current) return;
    sourceFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog({ phase: "ready", transaction: { ...transaction }, returnTo });
  } };
  return <Context.Provider value={controller}>{children}<Toaster protectedNotifications={entries.map((item) => ({ id: noticeID(item.id), content: <UndoNotificationView id={item.id} summary={item.summary} seconds={Math.max(0, Math.ceil((item.expires - now) / 1000))} phase={item.phase} failure={item.failure}
      onUndo={() => { void attemptUndo(item, "undo"); }} onCheck={() => { void attemptUndo(item, "read"); }} /> }))} />
    <TransactionDeleteView state={dialog} onCancel={() => { if (!deleteLock.current) setDialog(undefined); }} onConfirm={() => { void confirmDelete(); }} onRead={() => { void readLatest(); }}
      onReturn={() => { const current = liveDialog.current; setDialog(undefined); if (current) void refresh(epoch.current, current.returnTo, current.transaction.id); }}
      finalFocus={() => sourceFocus.current?.isConnected ? sourceFocus.current : document.querySelector<HTMLElement>("#txn-results-title")} />
  </Context.Provider>;
}

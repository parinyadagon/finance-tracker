"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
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
import { TransactionDeleteView, type DeleteDialogState } from "./transaction-delete-view";
import { UndoNotificationView } from "./undo-notification-view";

type Entry = { id: string; summary: string; token: string; expires: number; version: number; pending?: boolean; checking?: boolean; failure?: string };
type Controller = { revision: number; deletedIDs: string[]; requestDelete: (item: TransactionSummaryResponse, returnTo?: string) => void };
const Context = createContext<Controller | undefined>(undefined);
export function useTransactionLifecycle() { return useContext(Context); }
const monotonicNow = () => performance.now();
const noticeID = (id: string) => `ft14-undo-${id}`;
const unknownMutation = (error: unknown) => !isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408;

export function TransactionLifecycleProvider({ children, remove = deleteTransaction, restore = undoTransaction, read = readTransactionDetail, invalidate = invalidateTransactionViews, clock = monotonicNow }: {
  children: ReactNode; remove?: typeof deleteTransaction; restore?: typeof undoTransaction; read?: typeof readTransactionDetail; invalidate?: () => Promise<void>; clock?: () => number;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DeleteDialogState>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [revision, setRevision] = useState(0);
  const [deletedIDs, setDeletedIDs] = useState<string[]>([]);
  const [now, setNow] = useState(clock);
  const liveDialog = useRef(dialog); liveDialog.current = dialog;
  const liveEntries = useRef(entries); liveEntries.current = entries;
  const epoch = useRef(0);
  const ended = useRef(false);
  const deleteLock = useRef(false);
  const undoLocks = useRef(new Set<string>());
  const aborts = useRef(new Set<AbortController>());
  const sourceFocus = useRef<HTMLElement | null>(null);
  const previousNotices = useRef<string[]>([]);

  useEffect(() => {
    ended.current = false;
    const reset = () => {
      epoch.current++; ended.current = true; deleteLock.current = false; undoLocks.current.clear();
      for (const controller of aborts.current) controller.abort();
      aborts.current.clear();
      for (const item of liveEntries.current) toast.close(noticeID(item.id));
      toast.close("ft14-refresh"); setDialog(undefined); setEntries([]); setDeletedIDs([]);
    };
    const unsubscribe = subscribeBrowserSessionReset(reset);
    return () => { unsubscribe(); reset(); };
  }, []);

  useEffect(() => {
    if (entries.length === 0) return;
    const timer = setInterval(() => {
      const instant = clock(); setNow(instant);
      setEntries((items) => items.filter((item) => item.pending || item.checking || item.expires > instant)
        .map((item) => item.expires <= instant ? { ...item, token: "" } : item));
    }, 250);
    return () => clearInterval(timer);
  }, [entries.length, clock]);

  async function refresh(generation: number, returnTo?: string, id?: string) {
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

  function patchEntry(id: string, patch: Partial<Entry>) { setEntries((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item)); }
  function removeEntry(id: string) { setEntries((items) => items.filter((item) => item.id !== id)); toast.close(noticeID(id)); }
  function restoredEntry(id: string) { removeEntry(id); setDeletedIDs((ids) => ids.filter((value) => value !== id)); setRevision((value) => value + 1); }

  async function attemptUndo(entry: Entry, checking = false) {
    if (ended.current || undoLocks.current.has(entry.id)) return;
    if (!checking && (clock() >= entry.expires || !entry.token)) { removeEntry(entry.id); return; }
    undoLocks.current.add(entry.id); patchEntry(entry.id, { pending: true, failure: undefined });
    const generation = epoch.current, controller = new AbortController(); aborts.current.add(controller);
    try {
      if (checking) {
        try {
          const latest = await read(entry.id, controller.signal);
          if (generation !== epoch.current) return;
          if (latest.version >= entry.version + 2) { restoredEntry(entry.id); toast.add({ title: "ตรวจแล้วรายการกลับมาใช้งานได้", type: "success" }); void refresh(generation); return; }
          throw new Error("unexpected active version");
        } catch (error) {
          if (generation !== epoch.current) return;
          if (isAPIError(error) && error.kind === "http" && error.status === 404) {
            if (clock() < entry.expires) patchEntry(entry.id, { pending: false, checking: false, failure: "รายการยังไม่กลับมา สามารถลอง Undo อีกครั้งได้" });
            else { removeEntry(entry.id); toast.add({ title: "ไม่พบรายการที่ใช้งานได้ และช่วง Undo สิ้นสุดแล้ว", type: "info" }); void refresh(generation); }
            return;
          }
          throw error;
        }
      }
      const latest = await restore(entry.token, controller.signal);
      if (generation !== epoch.current) return;
      if (latest.id !== entry.id || latest.version !== entry.version + 2) throw new Error("unexpected restored representation");
      restoredEntry(entry.id); toast.add({ title: "Undo สำเร็จ", type: "success" }); void refresh(generation);
    } catch (error) {
      if (generation !== epoch.current) return;
      if (isAPIError(error) && error.kind === "http" && error.status === 410) { removeEntry(entry.id); setDeletedIDs((ids) => ids.filter((id) => id !== entry.id)); setRevision((value) => value + 1); toast.add({ title: "Undo ใช้ไม่ได้แล้ว กรุณาตรวจรายการล่าสุด", type: "info" }); void refresh(generation); }
      else patchEntry(entry.id, { pending: false, checking: checking || unknownMutation(error), failure: checking || unknownMutation(error) ? "ยังยืนยันผล Undo ไม่ได้ กรุณาตรวจข้อมูลล่าสุดก่อนส่งอีกครั้ง" : presentAPIError(error).message });
    } finally { aborts.current.delete(controller); if (generation === epoch.current) undoLocks.current.delete(entry.id); }
  }

  useEffect(() => {
    const ids = entries.map((item) => noticeID(item.id));
    for (const id of previousNotices.current) if (!ids.includes(id)) toast.close(id);
    previousNotices.current = ids;
    for (const item of entries) toast.add({ data: { content: <UndoNotificationView id={item.id} summary={item.summary} seconds={Math.max(0, Math.ceil((item.expires - now) / 1000))} pending={Boolean(item.pending)} checking={Boolean(item.checking)} failure={item.failure}
      onUndo={() => { void attemptUndo(item); }} onCheck={() => { void attemptUndo(item, true); }} /> }, id: noticeID(item.id), timeout: 0 });
  });

  async function confirmDelete() {
    const current = liveDialog.current;
    if (!current || current.needsRead || current.gone || deleteLock.current || ended.current) return;
    deleteLock.current = true; setDialog({ ...current, pending: true, message: undefined });
    const generation = epoch.current, controller = new AbortController(); aborts.current.add(controller);
    try {
      const deleted = await remove(current.transaction.id, current.transaction.version, controller.signal);
      if (generation !== epoch.current) return;
      const instant = clock(); setNow(instant);
      const item = current.transaction;
      const summary = `${item.categoryName ?? "ไม่มีหมวดหมู่"} · ${formatTransactionMoney(item.amountMinor)}${item.note ? ` · ${item.note}` : ""}`;
      setEntries((items) => [...items.filter((entry) => entry.id !== item.id), { id: item.id, summary, token: deleted.undoToken, expires: instant + Math.max(0, Math.min(10000, Date.parse(deleted.undoExpiresAt) - Date.parse(deleted.serverTime))), version: item.version }]);
      setDeletedIDs((ids) => [...ids.filter((id) => id !== current.transaction.id), current.transaction.id]); setRevision((value) => value + 1);
      setDialog(undefined); void refresh(generation, current.returnTo, current.transaction.id);
    } catch (error) {
      if (generation !== epoch.current) return;
      const conflict = isAPIError(error) && error.kind === "http" && error.status === 409;
      const gone = isAPIError(error) && error.kind === "http" && error.status === 404;
      const failure = presentAPIError(error);
      setDialog({ ...current, pending: false, needsRead: conflict || unknownMutation(error), gone, requestId: failure.requestId,
        message: gone ? "ไม่พบรายการที่ใช้งานได้ กรุณาตรวจรายการล่าสุด" : conflict ? "ข้อมูลถูกแก้จากอุปกรณ์อื่น โหลดรายการล่าสุดและยืนยันใหม่ก่อนลบ" : unknownMutation(error) ? "ยังยืนยันผลการลบไม่ได้ กรุณาโหลดข้อมูลล่าสุดก่อนส่งอีกครั้ง" : failure.message });
    } finally { aborts.current.delete(controller); if (generation === epoch.current) deleteLock.current = false; }
  }

  async function readLatest() {
    const current = liveDialog.current;
    if (!current || deleteLock.current || ended.current) return;
    deleteLock.current = true; setDialog({ ...current, pending: true });
    const generation = epoch.current, controller = new AbortController(); aborts.current.add(controller);
    try {
      const latest = await read(current.transaction.id, controller.signal);
      if (generation === epoch.current) setDialog({ transaction: latest, returnTo: current.returnTo, message: "โหลดข้อมูลล่าสุดแล้ว กรุณาตรวจรายการและยืนยันลบอีกครั้ง" });
    } catch (error) {
      if (generation !== epoch.current) return;
      const gone = isAPIError(error) && error.kind === "http" && error.status === 404;
      setDialog({ ...current, pending: false, needsRead: !gone, gone, message: gone ? "รายการนี้ถูกลบหรือไม่สามารถเข้าถึงได้ หากไม่ได้รับ Undo token จะกู้ Undo จากคำขอนี้ไม่ได้" : "โหลดข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านอีกครั้ง" });
      if (gone) void refresh(generation);
    } finally { aborts.current.delete(controller); if (generation === epoch.current) deleteLock.current = false; }
  }

  const controller: Controller = { revision, deletedIDs, requestDelete: (transaction, returnTo) => {
    if (ended.current || deleteLock.current || liveDialog.current) return;
    sourceFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog({ transaction: { ...transaction }, returnTo });
  } };
  return <Context.Provider value={controller}>{children}<Toaster />
    <TransactionDeleteView state={dialog} onCancel={() => { if (!deleteLock.current) setDialog(undefined); }} onConfirm={() => { void confirmDelete(); }} onRead={() => { void readLatest(); }}
      onReturn={() => { const current = liveDialog.current; setDialog(undefined); if (current) void refresh(epoch.current, current.returnTo, current.transaction.id); }}
      finalFocus={() => sourceFocus.current?.isConnected ? sourceFocus.current : document.querySelector<HTMLElement>("#txn-results-title")} />
  </Context.Provider>;
}

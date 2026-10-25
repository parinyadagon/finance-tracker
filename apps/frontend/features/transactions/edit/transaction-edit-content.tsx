"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useController, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { PresentedAPIError } from "@/lib/api/error-presenter";
import { presentAPIError } from "@/lib/api/error-presenter";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { APIError, isAPIError } from "@/lib/api/error";
import { readTransactionEditViews, updateTransaction } from "@/features/transactions/api/browser";
import { invalidateTransactionViews } from "@/features/transactions/api/revalidate";
import { useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import { changeEditType, editFormSchema, editOptions, editValues, type EditFormInput, type EditFormValues, type TransactionEditSnapshot } from "./edit-schema";
import { editRecoveryReducer, initialRecovery, projectRecovery } from "./edit-recovery";
import { transactionReturnTo } from "./navigation";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AdjustmentReasonContent } from "./adjustment-reason-content";
import { TransactionEditView } from "./transaction-edit-view";

export type TransactionEditInitial = { snapshot?: TransactionEditSnapshot; failure?: PresentedAPIError };
const empty: EditFormInput = { type: "income", destinationAccountId: "", categoryId: "", amount: "", occurredAt: "", note: "" };
const fieldOrder = ["type", "sourceAccountId", "destinationAccountId", "categoryId", "amount", "occurredAt", "note"] as const;

type TransactionEditContentProps = {
  id: string; initial: TransactionEditInitial; returnTo: string; initialNow: string;
  update?: typeof updateTransaction; read?: typeof readTransactionEditViews; invalidate?: () => Promise<void>;
};

export function TransactionEditContent(props: TransactionEditContentProps) {
  const [initial, setInitial] = useState(props.initial);
  const [reading, setReading] = useState(false);
  const [ended, setEnded] = useState(false);
  const epoch = useRef(0), lock = useRef(false);
  useEffect(() => {
    const cancel = () => { epoch.current++; };
    const unsubscribe = subscribeBrowserSessionReset(() => { cancel(); setEnded(true); });
    return () => { cancel(); unsubscribe(); };
  }, []);
  async function recover() {
    if (lock.current || ended) return;
    lock.current = true; setReading(true); const generation = epoch.current;
    try {
      const snapshot = await (props.read ?? readTransactionEditViews)(props.id);
      if (generation !== epoch.current) return;
      if (snapshot.transaction.id.toLowerCase() !== props.id.toLowerCase()) throw APIError.protocol(200);
      setInitial({ snapshot });
    } catch (error) { if (generation === epoch.current) setInitial({ failure: { ...presentAPIError(error), message: "อ่านข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านอีกครั้งก่อนบันทึก" } }); }
    finally { if (generation === epoch.current) { lock.current = false; setReading(false); } }
  }
  if (ended) return <p role="status">เซสชันสิ้นสุดแล้ว กำลังกลับไปหน้าเข้าสู่ระบบ</p>;
  if (!initial.snapshot) return <section className="mx-auto flex max-w-2xl flex-col gap-4"><h1 className="text-page-title font-semibold">แก้ไขรายการ</h1>
    <Alert variant="destructive"><AlertTitle>โหลดรายการไม่ได้</AlertTitle><AlertDescription><p>{initial.failure?.message}</p>{initial.failure?.requestId && <p>รหัสอ้างอิง: {initial.failure.requestId}</p>}</AlertDescription></Alert>
    <Button type="button" disabled={reading} onClick={() => { void recover(); }}>ตรวจผล / โหลดข้อมูลล่าสุด</Button></section>;
  if (initial.snapshot.transaction.type === "adjustment") return <AdjustmentReasonContent transaction={initial.snapshot.transaction} returnTo={props.returnTo} invalidate={props.invalidate} />;
  return <OrdinaryTransactionEditContent {...props} initial={initial} />;
}

function OrdinaryTransactionEditContent({ id, initial, returnTo, initialNow, update = updateTransaction, read = readTransactionEditViews, invalidate = invalidateTransactionViews }: TransactionEditContentProps) {
  const router = useRouter();
  const lifecycle = useTransactionLifecycle();
  const [recovery, dispatch] = useReducer(editRecoveryReducer, initial, initialRecovery);
  const { snapshot } = projectRecovery(recovery);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const epoch = useRef(0), locked = useRef(false), controller = useRef<AbortController | undefined>(undefined);
  const failureRef = useRef<HTMLDivElement>(null);
  const [clock] = useState(() => { const started = Date.now(); return () => new Date(Date.parse(initialNow) + Date.now() - started); });
  const { register, control, handleSubmit, reset, getValues, getFieldState, setFocus, setError, formState } = useForm<EditFormInput, unknown, EditFormValues>({
    resolver: zodResolver(editFormSchema(snapshot, clock)),
    defaultValues: initial.snapshot ? editValues(initial.snapshot.transaction) : empty, shouldFocusError: false,
  });
  const type = useWatch({ control, name: "type" });
  const draft = useWatch({ control });
  const { failure, latest, notice, busy, reading, blocked, saved, showReload, sessionEnded, canUseLatest } = projectRecovery(recovery, draft);
  const { field: typeField } = useController({ control, name: "type" });
  const { field: sourceField } = useController({ control, name: "sourceAccountId", defaultValue: "" });
  const { field: destinationField } = useController({ control, name: "destinationAccountId", defaultValue: "" });
  const { field: categoryField } = useController({ control, name: "categoryId", defaultValue: "" });
  const { field: timeField } = useController({ control, name: "occurredAt" });
  const selectedAccount = snapshot?.accounts.find((account) => account.id === (type === "income" ? destinationField.value : sourceField.value));
  const balanceWarning = selectedAccount && BigInt(selectedAccount.balanceMinor) < BigInt(0)
    ? { name: selectedAccount.name, balanceMinor: selectedAccount.balanceMinor } : undefined;

  useEffect(() => {
    const cancelPending = () => { epoch.current++; controller.current?.abort(); };
    const unsubscribe = subscribeBrowserSessionReset(() => {
      cancelPending(); locked.current = true;
      dispatch({ kind: "session-reset" }); reset(empty); setConfirmReplace(false);
    });
    return () => { cancelPending(); unsubscribe(); };
  }, [reset]);
  useEffect(() => { if (failure) failureRef.current?.focus(); }, [failure]);

  async function finish(generation: number) {
    await (lifecycle ? lifecycle.confirmedChange() : invalidate());
    if (generation !== epoch.current) return;
    router.replace(transactionReturnTo(returnTo)); router.refresh();
  }

  async function returnAfterSave() {
    if (locked.current || (recovery.kind !== "saved" && !(recovery.kind === "comparing" && canUseLatest))) return;
    locked.current = true;
    if (recovery.kind === "saved") dispatch({ kind: "return-started" });
    else dispatch({ kind: "accept-latest-started", draft });
    const generation = epoch.current;
    try { await finish(generation); if (generation === epoch.current) dispatch({ kind: "return-finished" }); }
    catch { if (generation === epoch.current) dispatch({ kind: "return-failed", failure: { category: "unknown", message: "บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้ กรุณาลองกลับรายการอีกครั้ง", retryable: true, fieldErrors: {} } }); }
    finally { if (generation === epoch.current) locked.current = false; }
  }

  async function reload() {
    if (locked.current || saved) return;
    locked.current = true; dispatch({ kind: "read-started" });
    const generation = epoch.current;
    controller.current = new AbortController();
    try {
      const current = await read(id, controller.current.signal);
      if (generation !== epoch.current) return;
      if (current.transaction.id.toLowerCase() !== id.toLowerCase()) throw APIError.protocol(200);
      if (!snapshot) reset(editValues(current.transaction));
      dispatch({ kind: "read-succeeded", current });
    } catch (error) {
      if (generation === epoch.current) dispatch({ kind: "read-failed", failure: { ...presentAPIError(error), message: "อ่านข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านอีกครั้งก่อนบันทึก" } });
    } finally { if (generation === epoch.current) locked.current = false; }
  }

  async function submit(values: EditFormValues) {
    if (recovery.kind !== "ready" || locked.current) return;
    locked.current = true;
    const snapshot = recovery.snapshot;
    const generation = epoch.current;
    controller.current = new AbortController();
    try {
      const command = { ...values, version: snapshot.transaction.version };
      dispatch({ kind: "update-started", command });
      const result = await update(id, command, controller.current.signal);
      if (generation !== epoch.current) return;
      dispatch({ kind: "update-confirmed", result });
      try { await finish(generation); if (generation === epoch.current) dispatch({ kind: "return-finished" }); }
      catch { if (generation === epoch.current) dispatch({ kind: "return-failed", failure: { category: "unknown", message: "บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้ กรุณาลองกลับรายการอีกครั้ง", retryable: true, fieldErrors: {} } }); }
    } catch (error) {
      if (generation !== epoch.current) return;
      if (isAPIError(error) && error.kind === "http" && error.status === 409 && error.code === "RESOURCE_CONFLICT") {
        const current = error.currentTransaction;
        dispatch({ kind: "update-failed", outcome: { kind: "conflict",
          latest: current && current.id.toLowerCase() === id.toLowerCase() ? { ...snapshot, transaction: current } : undefined,
          failure: { ...presentAPIError(error), message: "ข้อมูลถูกแก้จากอุปกรณ์อื่น กรุณาตรวจข้อมูลล่าสุดก่อนตัดสินใจใหม่" } } });
      } else if (!isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408) {
        dispatch({ kind: "update-failed", outcome: { kind: "uncertain",
          failure: { ...presentAPIError(error), message: "ยังยืนยันผลการบันทึกไม่ได้ กรุณาอ่านข้อมูลล่าสุดก่อนส่งอีกครั้ง" } } });
      } else {
        dispatch({ kind: "update-failed", outcome: { kind: "rejected", failure: presentAPIError(error) } });
        const mapping = { amountMinor: "amount", occurredAt: "occurredAt", categoryId: "categoryId", sourceAccountId: "sourceAccountId", destinationAccountId: "destinationAccountId", note: "note", type: "type" } as const;
        const messages = { amount: "จำนวนเงินไม่ผ่านการตรวจสอบ", occurredAt: "วันและเวลาไม่ผ่านการตรวจสอบ", categoryId: "กรุณาตรวจหมวดให้ตรงประเภทและสถานะล่าสุด", sourceAccountId: "กรุณาตรวจบัญชีต้นทางและสถานะล่าสุด", destinationAccountId: "กรุณาตรวจบัญชีปลายทางและสถานะล่าสุด", note: "กรุณาตรวจหมายเหตุ", type: "กรุณาเลือกประเภทที่รองรับ" };
        for (const [key, field] of Object.entries(mapping)) {
          if (error.fieldErrors[key]?.length) setError(field, { type: "server", message: messages[field] });
        }
      }
    } finally {
      if (generation === epoch.current) locked.current = false;
    }
  }

  return <TransactionEditView snapshot={snapshot} sessionEnded={sessionEnded} type={type} options={editOptions(snapshot, type)} balanceWarning={balanceWarning}
    onDelete={lifecycle && snapshot ? () => lifecycle.requestDelete(snapshot.transaction, transactionReturnTo(returnTo)) : undefined}
    fields={{ type: typeField, sourceAccountId: sourceField, destinationAccountId: destinationField, categoryId: categoryField, occurredAt: timeField, amount: register("amount"), note: register("note") }} errors={Object.fromEntries(fieldOrder.map((field) => [field, getFieldState(field, formState).error]))}
    busy={busy} reading={reading} blocked={blocked} latest={latest?.transaction} confirmReplace={confirmReplace}
    notice={notice} showReload={showReload} onReload={() => void reload()} canUseLatest={canUseLatest}
    onUseLatest={() => { if (latest && canUseLatest) void returnAfterSave(); }} saved={saved} onReturnSaved={() => { if (saved) void returnAfterSave(); }}
    onRequestReplace={() => { if (!locked.current && latest) setConfirmReplace(true); }} onCancelReplace={() => setConfirmReplace(false)}
    onConfirmReplace={() => {
      if (!latest || locked.current || !["income", "expense", "transfer"].includes(latest.transaction.type)) return;
      reset(editValues(latest.transaction)); dispatch({ kind: "latest-replaced" }); setConfirmReplace(false); setFocus("amount");
    }}
    failure={failure} failureRef={failureRef} returnTo={transactionReturnTo(returnTo)}
    onSubmit={(event) => void handleSubmit(submit, () => { const field = fieldOrder.find((key) => getFieldState(key).invalid); if (field) setFocus(field); })(event)}
    onTypeChange={(next) => { if (locked.current || next === type) return; reset(changeEditType(getValues(), next), { keepDefaultValues: true }); }} />;
}

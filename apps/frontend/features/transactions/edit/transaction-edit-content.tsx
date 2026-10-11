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
import { editFormSchema, editOptions, editValues, type EditFormInput, type EditFormValues, type TransactionEditSnapshot } from "./edit-schema";
import { editRecoveryReducer, initialRecovery, projectRecovery } from "./edit-recovery";
import { transactionReturnTo } from "./navigation";
import { TransactionEditView } from "./transaction-edit-view";

export type TransactionEditInitial = { snapshot?: TransactionEditSnapshot; failure?: PresentedAPIError };
const empty: EditFormInput = { type: "income", accountId: "", categoryId: "", amount: "", occurredAt: "", note: "" };
const fieldOrder = ["type", "accountId", "categoryId", "amount", "occurredAt", "note"] as const;

type TransactionEditContentProps = {
  id: string; initial: TransactionEditInitial; returnTo: string; initialNow: string;
  update?: typeof updateTransaction; read?: typeof readTransactionEditViews; invalidate?: () => Promise<void>;
};

export function TransactionEditContent({ id, initial, returnTo, initialNow, update = updateTransaction, read = readTransactionEditViews, invalidate = invalidateTransactionViews }: TransactionEditContentProps) {
  const router = useRouter();
  const lifecycle = useTransactionLifecycle();
  const [recovery, dispatch] = useReducer(editRecoveryReducer, initial, initialRecovery);
  const { snapshot } = projectRecovery(recovery);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const epoch = useRef(0), locked = useRef(false), controller = useRef<AbortController | undefined>(undefined);
  const failureRef = useRef<HTMLDivElement>(null);
  const [clock] = useState(() => { const started = Date.now(); return () => new Date(Date.parse(initialNow) + Date.now() - started); });
  const { register, control, handleSubmit, reset, setValue, setFocus, setError, formState: { errors } } = useForm<EditFormInput, unknown, EditFormValues>({
    resolver: zodResolver(editFormSchema(snapshot, clock)),
    defaultValues: initial.snapshot ? editValues(initial.snapshot.transaction) : empty, shouldFocusError: false,
  });
  const type = useWatch({ control, name: "type" });
  const draft = useWatch({ control });
  const { failure, latest, notice, busy, reading, blocked, saved, showReload, sessionEnded, canUseLatest } = projectRecovery(recovery, draft);
  const { field: typeField } = useController({ control, name: "type" });
  const { field: accountField } = useController({ control, name: "accountId" });
  const { field: categoryField } = useController({ control, name: "categoryId" });
  const { field: timeField } = useController({ control, name: "occurredAt" });
  const selectedAccount = snapshot?.accounts.find((account) => account.id === accountField.value);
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
    await invalidate();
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
        const mapping = { amountMinor: "amount", occurredAt: "occurredAt", categoryId: "categoryId", sourceAccountId: "accountId", destinationAccountId: "accountId", note: "note", type: "type" } as const;
        const messages = { amount: "จำนวนเงินไม่ผ่านการตรวจสอบ", occurredAt: "วันและเวลาไม่ผ่านการตรวจสอบ", categoryId: "กรุณาตรวจหมวดให้ตรงประเภทและสถานะล่าสุด", accountId: "กรุณาตรวจบัญชีและสถานะล่าสุด", note: "กรุณาตรวจหมายเหตุ", type: "กรุณาเลือกประเภทที่รองรับ" };
        for (const key of Object.keys(error.fieldErrors)) {
          const field = mapping[key as keyof typeof mapping];
          if (field) setError(field, { type: "server", message: messages[field] });
        }
      }
    } finally {
      if (generation === epoch.current) locked.current = false;
    }
  }

  return <TransactionEditView snapshot={snapshot} sessionEnded={sessionEnded} type={type} options={editOptions(snapshot, type)} balanceWarning={balanceWarning}
    onDelete={lifecycle && snapshot ? () => lifecycle.requestDelete(snapshot.transaction, transactionReturnTo(returnTo)) : undefined}
    fields={{ type: typeField, accountId: accountField, categoryId: categoryField, occurredAt: timeField, amount: register("amount"), note: register("note") }} errors={errors}
    busy={busy} reading={reading} blocked={blocked} latest={latest?.transaction} confirmReplace={confirmReplace}
    notice={notice} showReload={showReload} onReload={() => void reload()} canUseLatest={canUseLatest}
    onUseLatest={() => { if (latest && canUseLatest) void returnAfterSave(); }} saved={saved} onReturnSaved={() => { if (saved) void returnAfterSave(); }}
    onRequestReplace={() => { if (!locked.current && latest) setConfirmReplace(true); }} onCancelReplace={() => setConfirmReplace(false)}
    onConfirmReplace={() => {
      if (!latest || locked.current || !["income", "expense"].includes(latest.transaction.type)) return;
      reset(editValues(latest.transaction)); dispatch({ kind: "latest-replaced" }); setConfirmReplace(false); setFocus("amount");
    }}
    failure={failure} failureRef={failureRef} returnTo={transactionReturnTo(returnTo)}
    onSubmit={(event) => void handleSubmit(submit, (invalid) => { const field = fieldOrder.find((key) => invalid[key]); if (field) setFocus(field); })(event)}
    onTypeChange={(next) => { if (locked.current || next === type) return; setValue("type", next, { shouldDirty: true }); setValue("categoryId", "", { shouldDirty: true }); }} />;
}

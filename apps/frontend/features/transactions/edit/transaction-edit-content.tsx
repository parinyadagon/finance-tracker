"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useController, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { PresentedAPIError } from "@/lib/api/error-presenter";
import { presentAPIError } from "@/lib/api/error-presenter";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { APIError, isAPIError } from "@/lib/api/error";
import type { TransactionDetailResponse, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { readTransactionEditViews, updateTransaction } from "@/features/transactions/api/browser";
import { invalidateTransactionViews } from "@/features/transactions/api/revalidate";
import { useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import { editFormSchema, editOptions, editValues, matchesDraft, matchesEdit, type EditFormInput, type EditFormValues, type TransactionEditSnapshot } from "./edit-schema";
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
  const [snapshot, setSnapshot] = useState(initial.snapshot);
  const [failure, setFailure] = useState(initial.failure);
  const [saving, setSaving] = useState(false);
  const [latest, setLatest] = useState<TransactionEditSnapshot>();
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [mustRead, setMustRead] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [saved, setSaved] = useState<TransactionDetailResponse>();
  const [notice, setNotice] = useState<string>();
  const [candidate, setCandidate] = useState<UpdateTransactionRequest>();
  const epoch = useRef(0), locked = useRef(false), controller = useRef<AbortController | undefined>(undefined);
  const failureRef = useRef<HTMLDivElement>(null);
  const [clock] = useState(() => { const started = Date.now(); return () => new Date(Date.parse(initialNow) + Date.now() - started); });
  const { register, control, handleSubmit, reset, setValue, setFocus, setError, formState: { errors } } = useForm<EditFormInput, unknown, EditFormValues>({
    resolver: zodResolver(editFormSchema(snapshot, clock)),
    defaultValues: initial.snapshot ? editValues(initial.snapshot.transaction) : empty, shouldFocusError: false,
  });
  const type = useWatch({ control, name: "type" });
  const draft = useWatch({ control });
  const canUseLatest = Boolean(candidate && latest && snapshot && latest.transaction.version > candidate.version
    && matchesEdit(candidate, latest.transaction) && matchesDraft(draft, snapshot.transaction, latest.transaction));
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
      setCandidate(undefined); reset(empty); setSnapshot(undefined); setLatest(undefined); setConfirmReplace(false); setMustRead(false); setFailure(undefined); setSaving(false); setSaved(undefined); setNotice(undefined); setSessionEnded(true);
    });
    return () => { cancelPending(); unsubscribe(); };
  }, [reset]);
  useEffect(() => { if (failure) failureRef.current?.focus(); }, [failure]);

  async function finish(generation: number) {
    await invalidate();
    if (generation !== epoch.current) return;
    router.replace(transactionReturnTo(returnTo)); router.refresh();
  }

  async function returnAfterSave(result: TransactionDetailResponse) {
    if (locked.current) return;
    locked.current = true; setSaving(true); setSaved(result); setFailure(undefined);
    const generation = epoch.current;
    try { await finish(generation); }
    catch { if (generation === epoch.current) setFailure({ category: "unknown", message: "บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้ กรุณาลองกลับรายการอีกครั้ง", retryable: true, fieldErrors: {} }); }
    finally { if (generation === epoch.current) { locked.current = false; setSaving(false); } }
  }

  async function reload() {
    if (locked.current || saved) return;
    locked.current = true; setSaving(true); setFailure(undefined); setNotice(undefined);
    const generation = epoch.current;
    controller.current = new AbortController();
    try {
      const current = await read(id, controller.current.signal);
      if (generation !== epoch.current) return;
      if (current.transaction.id.toLowerCase() !== id.toLowerCase()) throw APIError.protocol(200);
      if (!snapshot) { setSnapshot(current); reset(editValues(current.transaction)); setMustRead(false); }
      else if (current.transaction.version === snapshot.transaction.version) {
        // Refresh choices without replacing the user's fields. A retry is always explicit.
        setSnapshot(current); setLatest(undefined); setMustRead(false);
        setNotice("ตรวจแล้วข้อมูลยังเป็น version เดิม ค่าที่กรอกยังอยู่ สามารถลองบันทึกอีกครั้งได้");
      } else { setLatest(current); setMustRead(true); }
    } catch (error) {
      if (generation === epoch.current) setFailure({ ...presentAPIError(error), message: "อ่านข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านอีกครั้งก่อนบันทึก" });
    } finally { if (generation === epoch.current) { locked.current = false; setSaving(false); } }
  }

  async function submit(values: EditFormValues) {
    if (!snapshot || locked.current || latest || mustRead || saved) return;
    locked.current = true; setSaving(true); setFailure(undefined); setNotice(undefined);
    const generation = epoch.current;
    controller.current = new AbortController();
    try {
      const command = { ...values, version: snapshot.transaction.version };
      setCandidate(command);
      const result = await update(id, command, controller.current.signal);
      if (generation !== epoch.current) return;
      setSaved(result);
      try { await finish(generation); }
      catch { if (generation === epoch.current) setFailure({ category: "unknown", message: "บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้ กรุณาลองกลับรายการอีกครั้ง", retryable: true, fieldErrors: {} }); }
    } catch (error) {
      if (generation !== epoch.current) return;
      if (isAPIError(error) && error.kind === "http" && error.status === 409 && error.code === "RESOURCE_CONFLICT") {
        const current = error.currentTransaction;
        if (current && current.id.toLowerCase() === id.toLowerCase()) setLatest({ ...snapshot, transaction: current });
        else setMustRead(true);
        setFailure({ ...presentAPIError(error), message: "ข้อมูลถูกแก้จากอุปกรณ์อื่น กรุณาตรวจข้อมูลล่าสุดก่อนตัดสินใจใหม่" });
      } else if (!isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408) {
        setMustRead(true);
        setFailure({ ...presentAPIError(error), message: "ยังยืนยันผลการบันทึกไม่ได้ กรุณาอ่านข้อมูลล่าสุดก่อนส่งอีกครั้ง" });
      } else {
        setFailure(presentAPIError(error));
        const mapping = { amountMinor: "amount", occurredAt: "occurredAt", categoryId: "categoryId", sourceAccountId: "accountId", destinationAccountId: "accountId", note: "note", type: "type" } as const;
        const messages = { amount: "จำนวนเงินไม่ผ่านการตรวจสอบ", occurredAt: "วันและเวลาไม่ผ่านการตรวจสอบ", categoryId: "กรุณาตรวจหมวดให้ตรงประเภทและสถานะล่าสุด", accountId: "กรุณาตรวจบัญชีและสถานะล่าสุด", note: "กรุณาตรวจหมายเหตุ", type: "กรุณาเลือกประเภทที่รองรับ" };
        for (const key of Object.keys(error.fieldErrors)) {
          const field = mapping[key as keyof typeof mapping];
          if (field) setError(field, { type: "server", message: messages[field] });
        }
      }
    } finally {
      if (generation === epoch.current) { locked.current = false; setSaving(false); }
    }
  }

  return <TransactionEditView snapshot={snapshot} sessionEnded={sessionEnded} type={type} options={editOptions(snapshot, type)} balanceWarning={balanceWarning}
    onDelete={lifecycle && snapshot ? () => lifecycle.requestDelete(snapshot.transaction, transactionReturnTo(returnTo)) : undefined}
    fields={{ type: typeField, accountId: accountField, categoryId: categoryField, occurredAt: timeField, amount: register("amount"), note: register("note") }} errors={errors}
    busy={saving || Boolean(saved)} reading={saving} blocked={Boolean(latest) || mustRead || Boolean(saved)} latest={latest?.transaction} confirmReplace={confirmReplace}
    notice={notice} showReload={!saved} onReload={() => void reload()} canUseLatest={canUseLatest && !saved}
    onUseLatest={() => { if (latest && canUseLatest) void returnAfterSave(latest.transaction); }} saved={Boolean(saved)} onReturnSaved={() => { if (saved) void returnAfterSave(saved); }}
    onRequestReplace={() => { if (!locked.current && latest) setConfirmReplace(true); }} onCancelReplace={() => setConfirmReplace(false)}
    onConfirmReplace={() => {
      if (!latest || locked.current || !["income", "expense"].includes(latest.transaction.type)) return;
      setCandidate(undefined); reset(editValues(latest.transaction)); setSnapshot(latest); setLatest(undefined); setMustRead(false); setFailure(undefined); setConfirmReplace(false); setNotice(undefined); setFocus("amount");
    }}
    failure={failure} failureRef={failureRef} returnTo={transactionReturnTo(returnTo)}
    onSubmit={(event) => void handleSubmit(submit, (invalid) => { const field = fieldOrder.find((key) => invalid[key]); if (field) setFocus(field); })(event)}
    onTypeChange={(next) => { if (locked.current || next === type) return; setValue("type", next, { shouldDirty: true }); setValue("categoryId", "", { shouldDirty: true }); }} />;
}

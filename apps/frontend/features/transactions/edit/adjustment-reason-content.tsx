"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useController, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { APIError, isAPIError } from "@/lib/api/error";
import { presentAPIError, type PresentedAPIError } from "@/lib/api/error-presenter";
import type { TransactionDetailResponse, UpdateAdjustmentReasonRequest } from "@/lib/api/generated/ledger";
import { readTransactionDetail } from "@/features/transactions/api/browser";
import { invalidateTransactionViews } from "@/features/transactions/api/revalidate";
import { useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import { sameAdjustmentIdentity, updateAdjustmentReason } from "@/features/transactions/reconciliation/api";
import { useTransactionFormReady } from "@/features/transactions/model/use-transaction-form-ready";
import { adjustmentReasonSchema, type AdjustmentReasonDraft } from "./adjustment-reason-schema";
import { transactionReturnTo } from "./navigation";
import { AdjustmentReasonView } from "./adjustment-reason-view";

type Ready = { kind: "ready"; base: TransactionDetailResponse; failure?: PresentedAPIError; notice?: string };
type Pending = { kind: "pending"; base: TransactionDetailResponse; candidate: UpdateAdjustmentReasonRequest };
type NeedsRead = { kind: "needs-read"; base: TransactionDetailResponse; candidate: UpdateAdjustmentReasonRequest; failure: PresentedAPIError };
type Comparing = { kind: "comparing"; base: TransactionDetailResponse; candidate: UpdateAdjustmentReasonRequest; latest: TransactionDetailResponse; failure?: PresentedAPIError };
type Saved = { kind: "saved"; base: TransactionDetailResponse; notice: string; failure?: PresentedAPIError };
type Ended = { kind: "ended"; base: TransactionDetailResponse };
type ReasonState = Ready | Pending | NeedsRead | Comparing | Saved | Ended;
type AdjustmentReasonContentProps = { transaction: TransactionDetailResponse; returnTo: string; update?: typeof updateAdjustmentReason; read?: typeof readTransactionDetail; invalidate?: () => Promise<void> };
export function AdjustmentReasonContent({ transaction, returnTo, update = updateAdjustmentReason, read = readTransactionDetail, invalidate = invalidateTransactionViews }: AdjustmentReasonContentProps) {
  const router = useRouter(), lifecycle = useTransactionLifecycle();
  const ready = useTransactionFormReady();
  const [state, setState] = useState<ReasonState>({ kind: "ready", base: transaction });
  const current = useRef(state), epoch = useRef(0), lock = useRef(false);
  const [reading, setReading] = useState(false);
  const { control, handleSubmit, reset, setFocus, setError, formState: { errors } } = useForm<AdjustmentReasonDraft>({ resolver: zodResolver(adjustmentReasonSchema), defaultValues: { reason: transaction.note ?? "" } });
  const { field: reasonField } = useController({ control, name: "reason" });
  const draft = useWatch({ control, name: "reason" });
  const change = (next: ReasonState) => { current.current = next; setState(next); };
  useEffect(() => {
    const cancel = () => { epoch.current++; };
    const unsubscribe = subscribeBrowserSessionReset(() => { cancel(); lock.current = true; reset({ reason: "" }); setState({ kind: "ended", base: transaction }); });
    return () => { cancel(); unsubscribe(); };
  }, [reset, transaction]);
  async function finish(generation: number, confirmed: boolean) {
    if (generation !== epoch.current) return;
    await (lifecycle ? confirmed ? lifecycle.confirmedChange() : lifecycle.refreshViews() : invalidate());
    if (generation !== epoch.current) return;
    router.replace(transactionReturnTo(returnTo)); router.refresh();
  }
  async function returnSaved(confirmed = false) {
    if (lock.current || current.current.kind !== "saved") return;
    lock.current = true; setReading(true); const generation = epoch.current;
    try { await finish(generation, confirmed); }
    catch { if (generation === epoch.current && current.current.kind === "saved") change({ ...current.current, failure: { category: "unavailable", message: "บันทึกสำเร็จ แต่โหลดรายการล่าสุดไม่ได้ ลองโหลดข้อมูลอีกครั้งโดยไม่ส่งเหตุผลซ้ำ", retryable: true, fieldErrors: {} } }); }
    finally { if (generation === epoch.current) { lock.current = false; setReading(false); } }
  }
  async function submit(values: AdjustmentReasonDraft) {
    if (!ready || lock.current || current.current.kind !== "ready") return;
    lock.current = true; const generation = epoch.current, base = current.current.base;
    const candidate = { reason: values.reason, version: base.version };
    change({ kind: "pending", base, candidate });
    try {
      const result = await update(base, candidate);
      if (generation !== epoch.current) return;
      change({ kind: "saved", base: result, notice: "บันทึกเหตุผลแล้ว" });
      lock.current = false; await returnSaved(true);
    } catch (error) {
      if (generation !== epoch.current) return;
      const failure = presentAPIError(error);
      if (isAPIError(error) && error.kind === "http" && error.code === "RESOURCE_CONFLICT") {
        const latest = error.currentTransaction;
        change(latest && sameAdjustmentIdentity(base, latest) ? { kind: "comparing", base, candidate, latest, failure } : { kind: "needs-read", base, candidate, failure });
      } else if (!isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408) change({ kind: "needs-read", base, candidate, failure: { ...failure, message: "ยังยืนยันผลการบันทึกไม่ได้ กรุณาอ่านข้อมูลล่าสุดก่อนส่งอีกครั้ง" } });
      else { change({ kind: "ready", base, failure }); if (error.fieldErrors.reason?.length) { setError("reason", { type: "server", message: "กรุณาตรวจเหตุผล 1–500 ตัวอักษร" }); setFocus("reason"); } }
    } finally { if (generation === epoch.current) lock.current = false; }
  }
  async function reload() {
    if (lock.current || current.current.kind !== "needs-read" && current.current.kind !== "comparing") return;
    lock.current = true; setReading(true); const generation = epoch.current, source = current.current;
    try {
      const latest = await read(source.base.id);
      if (generation !== epoch.current) return;
      if (!sameAdjustmentIdentity(source.base, latest) || latest.version < source.base.version) throw APIError.protocol(200);
      change(latest.version === source.base.version ? { kind: "ready", base: latest, notice: "ตรวจแล้วข้อมูลยังเป็น version เดิม ค่าที่กรอกยังอยู่ สามารถลองบันทึกอีกครั้งได้" }
        : { kind: "comparing", base: source.base, latest, candidate: source.candidate });
    } catch (error) { if (generation === epoch.current) change({ ...source, failure: { ...presentAPIError(error), message: "อ่านข้อมูลล่าสุดไม่ได้ กรุณาลองอ่านอีกครั้งก่อนบันทึก" } }); }
    finally { if (generation === epoch.current) { lock.current = false; setReading(false); } }
  }
  const parsed = adjustmentReasonSchema.safeParse({ reason: draft });
  const observed = state.kind === "comparing" && state.latest.version > state.candidate.version && state.latest.note === state.candidate.reason && parsed.success && parsed.data.reason === state.candidate.reason;
  const saved = state.kind === "saved";
  return <AdjustmentReasonView transaction={state.base} binding={reasonField} error={errors.reason?.message} draft={draft}
    failure={"failure" in state ? state.failure : undefined} latest={state.kind === "comparing" ? state.latest : undefined} notice={"notice" in state ? state.notice : undefined}
    preparing={!ready} busy={!ready || reading || state.kind === "pending"} blocked={state.kind !== "ready"} ended={state.kind === "ended"} saved={saved} observed={observed} returnTo={transactionReturnTo(returnTo)}
    onSubmit={(event) => { void handleSubmit(submit, () => setFocus("reason"))(event); }} onRead={() => { void reload(); }} onReturn={() => { void returnSaved(); }}
    onDelete={lifecycle ? () => lifecycle.requestDelete(state.base, transactionReturnTo(returnTo)) : undefined}
    onLoadLatest={() => { if (state.kind !== "comparing" || lock.current) return; reset({ reason: state.latest.note ?? "" }); change({ kind: "ready", base: state.latest }); setFocus("reason"); }}
    onKeepDraft={() => { if (state.kind === "comparing" && !lock.current) { change({ kind: "ready", base: state.latest }); setFocus("reason"); } }}
    onObserved={() => { if (state.kind === "comparing" && observed && !lock.current) { change({ kind: "saved", base: state.latest, notice: "ข้อมูลล่าสุดมีเหตุผลนี้แล้ว" }); void returnSaved(true); } }} />;
}

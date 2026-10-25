"use client";

import { useEffect, useRef, useState } from "react";
import { useController, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { readBrowserAccounts } from "@/features/accounts/client";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { parseSignedBalance } from "@/lib/money/signed-balance";
import { toBangkokInput } from "@/features/transactions/model/transaction-form-values";
import { useTransactionFormReady } from "@/features/transactions/model/use-transaction-form-ready";
import { useTransactionViews } from "@/features/transactions/model/use-transaction-views";
import { reconciliationSchema, type ReconciliationDraft, type ReconciliationValues } from "./schema";
import { useReconciliation } from "./operation";
import { ReconciliationView } from "./reconciliation-view";

type ReconciliationContentProps = { initialAccounts: AccountSummaryResponse[]; initialNow: string; accountId: string; invalidSelection: boolean; read?: typeof readBrowserAccounts };
export function ReconciliationContent({ initialAccounts, initialNow, accountId, invalidSelection, read = readBrowserAccounts }: ReconciliationContentProps) {
  const operation = useReconciliation(), { state } = operation;
  const ready = useTransactionFormReady();
  const { state: admitted, reload } = useTransactionViews({ initialViews: initialAccounts, read });
  const accounts = admitted.kind === "ready" ? admitted.value : [];
  const [clock] = useState(() => { const started = Date.now(); return () => new Date(Date.parse(initialNow) + Date.now() - started); });
  const blank = (selected = ""): ReconciliationDraft => ({ accountId: selected, actualBalance: "", occurredAt: toBangkokInput(clock()), reason: "" });
  const form = useForm<ReconciliationDraft, unknown, ReconciliationValues>({ resolver: zodResolver(reconciliationSchema(accounts, clock)), defaultValues: state.kind === "idle" ? { ...blank(accountId), occurredAt: toBangkokInput(new Date(initialNow)) } : state.submitted.rawDraft, shouldFocusError: false });
  const { control, handleSubmit, getValues, reset, setError, setFocus, formState: { errors } } = form;
  const accountField = useController({ name: "accountId", control }).field;
  const timeField = useController({ name: "occurredAt", control }).field;
  const actualField = useController({ name: "actualBalance", control }).field;
  const reasonField = useController({ name: "reason", control }).field;
  const amount = useWatch({ name: "actualBalance", control });
  const minor = parseSignedBalance(amount);
  const mounted = useRef(false);
  const [ended, setEnded] = useState(false);
  useEffect(() => subscribeBrowserSessionReset(() => { reset({ accountId: "", actualBalance: "", occurredAt: "", reason: "" }); setEnded(true); }), [reset]);
  useEffect(() => {
    if (mounted.current) return; mounted.current = true;
    if (state.kind === "saved") void operation.retryReads();
    else if (state.kind === "idle") setFocus("actualBalance");
  }, [operation, state.kind, setFocus]);
  useEffect(() => {
    if (state.kind !== "rejected" || state.failure.kind !== "validation") return;
    const mapping = [["actualBalanceMinor", "actualBalance"], ["occurredAt", "occurredAt"], ["reason", "reason"], ["accountId", "accountId"]] as const;
    let first: keyof ReconciliationDraft | undefined;
    for (const [server, field] of mapping) if (state.failure.fieldErrors[server]?.length) {
      first ??= field;
      setError(field, { type: "server", message: field === "occurredAt" ? "ตรวจวันเวลา วันเริ่มติดตาม และเวลาปัจจุบันของเซิร์ฟเวอร์" : "ข้อมูลไม่ผ่านการตรวจสอบ กรุณาตรวจค่าอีกครั้ง" });
    }
    if (first) setFocus(first);
  }, [state, setError, setFocus]);
  const options = state.kind !== "idle" && state.kind !== "rejected" ? [...state.submitted.options] : accounts.map(({ id, name }) => ({ id, name }));
  async function submit({ accountId, ...command }: ReconciliationValues) { if (ready && admitted.kind === "ready") await operation.submit({ accountId, command, rawDraft: getValues(), options }); }
  if (ended) return <p role="status">เซสชันสิ้นสุดแล้ว กำลังกลับไปหน้าเข้าสู่ระบบ</p>;
  return <ReconciliationView state={state} fields={{ accountId: accountField, actualBalance: actualField, occurredAt: timeField, reason: reasonField }} errors={errors} preparing={!ready}
    options={options} accounts={admitted.kind === "ready" ? admitted.value : undefined} readState={admitted.kind} invalidSelection={invalidSelection && !accountField.value} negative={minor !== undefined && BigInt(minor) < BigInt(0)}
    onSubmit={(event) => { void handleSubmit(submit, (invalid) => { const field = (["accountId", "actualBalance", "occurredAt", "reason"] as const).find((key) => invalid[key]); if (field) setFocus(field); })(event); }}
    onRetry={() => { void operation.retry(); }} onReload={() => { void reload().catch(() => {}); if (state.kind === "saved") void operation.retryReads(); }}
    onNew={() => { if (state.kind !== "saved") return; const selected = accounts.some((item) => item.id === state.submitted.accountId) ? state.submitted.accountId : ""; operation.startNew(); reset(blank(selected)); }} />;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useController, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { PresentedAPIError } from "@/lib/api/error-presenter";
import { presentAPIError } from "@/lib/api/error-presenter";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { updateTransaction } from "@/features/transactions/api/browser";
import { invalidateTransactionViews } from "@/features/transactions/api/revalidate";
import { editFormSchema, editOptions, editValues, type EditFormInput, type EditFormValues, type TransactionEditSnapshot } from "./edit-schema";
import { transactionReturnTo } from "./navigation";
import { TransactionEditView } from "./transaction-edit-view";

export type TransactionEditInitial = { snapshot?: TransactionEditSnapshot; failure?: PresentedAPIError };
const empty: EditFormInput = { type: "income", accountId: "", categoryId: "", amount: "", occurredAt: "", note: "" };
const fieldOrder = ["type", "accountId", "categoryId", "amount", "occurredAt", "note"] as const;

export function TransactionEditContent({ id, initial, returnTo, initialNow, update = updateTransaction, invalidate = invalidateTransactionViews }: {
  id: string; initial: TransactionEditInitial; returnTo: string; initialNow: string;
  update?: typeof updateTransaction; invalidate?: () => Promise<void>;
}) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState(initial.snapshot);
  const [failure, setFailure] = useState(initial.failure);
  const [saving, setSaving] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const epoch = useRef(0), locked = useRef(false), controller = useRef<AbortController | undefined>(undefined);
  const failureRef = useRef<HTMLDivElement>(null);
  const started = useRef(Date.now());
  const { register, control, handleSubmit, reset, setValue, setFocus, formState: { errors } } = useForm<EditFormInput, unknown, EditFormValues>({
    resolver: zodResolver(editFormSchema(snapshot, () => new Date(Date.parse(initialNow) + Date.now() - started.current))),
    defaultValues: initial.snapshot ? editValues(initial.snapshot.transaction) : empty, shouldFocusError: false,
  });
  const type = useWatch({ control, name: "type" });
  const { field: typeField } = useController({ control, name: "type" });
  const { field: accountField } = useController({ control, name: "accountId" });
  const { field: categoryField } = useController({ control, name: "categoryId" });
  const { field: timeField } = useController({ control, name: "occurredAt" });

  useEffect(() => {
    const unsubscribe = subscribeBrowserSessionReset(() => {
      epoch.current++; controller.current?.abort(); locked.current = true;
      reset(empty); setSnapshot(undefined); setFailure(undefined); setSaving(false); setSessionEnded(true);
    });
    return () => { epoch.current++; controller.current?.abort(); unsubscribe(); };
  }, [reset]);
  useEffect(() => { if (failure) failureRef.current?.focus(); }, [failure]);

  async function submit(values: EditFormValues) {
    if (!snapshot || locked.current) return;
    locked.current = true; setSaving(true); setFailure(undefined);
    const generation = epoch.current;
    controller.current = new AbortController();
    try {
      await update(id, { ...values, version: snapshot.transaction.version }, controller.current.signal);
      if (generation !== epoch.current) return;
      await invalidate();
      if (generation !== epoch.current) return;
      router.replace(transactionReturnTo(returnTo)); router.refresh();
    } catch (error) {
      if (generation === epoch.current) setFailure(presentAPIError(error));
    } finally {
      if (generation === epoch.current) { locked.current = false; setSaving(false); }
    }
  }

  return <TransactionEditView snapshot={snapshot} sessionEnded={sessionEnded} type={type} options={editOptions(snapshot, type)}
    fields={{ type: typeField, accountId: accountField, categoryId: categoryField, occurredAt: timeField, amount: register("amount"), note: register("note") }} errors={errors}
    busy={saving} failure={failure} failureRef={failureRef} returnTo={transactionReturnTo(returnTo)}
    onSubmit={(event) => void handleSubmit(submit, (invalid) => { const field = fieldOrder.find((key) => invalid[key]); if (field) setFocus(field); })(event)}
    onTypeChange={(next) => { if (locked.current || next === type) return; setValue("type", next, { shouldDirty: true }); setValue("categoryId", "", { shouldDirty: true }); }} />;
}

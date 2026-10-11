"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldPath, FieldValues, UseFormReturn } from "react-hook-form";
import type { createTransactionIntent } from "./transaction-intent";
import type { TerminalTransactionFailure } from "./transaction-failure";

type FormIntent<Payload extends object, Draft extends object> = Pick<
  ReturnType<ReturnType<typeof createTransactionIntent<Payload, Draft, unknown>>["useIntent"]>,
  "state" | "takeOutcome"
>;
type FormEffects<Draft extends FieldValues, Payload extends FieldValues> = Pick<
  UseFormReturn<Draft, unknown, Payload>, "reset" | "setError" | "setFocus"
>;
type AccountReference = { id: string };
type ViewAccounts = { accounts: readonly AccountReference[] };
type FocusTarget<Draft extends FieldValues> = { field: FieldPath<Draft> };
type OrchestrationArgs<Payload extends FieldValues, Draft extends FieldValues, Views extends ViewAccounts> = {
  controller: FormIntent<Payload, Draft>;
  views: Views;
  setViews: (views: Views) => void;
  read: () => Promise<Views>;
  form: FormEffects<Draft, Payload>;
  clock: () => Date;
  blankValues: (date: Date, accountId?: string) => Draft;
  accountId: (payload: Payload) => string;
  serverFields: readonly (readonly [keyof Payload & string, FieldPath<Draft>])[];
  fieldMessages: Record<FieldPath<Draft>, string>;
  entryField: FieldPath<Draft>;
  successNotice: string;
  refresh: () => void;
};

export function useTransactionFormOrchestration<Payload extends FieldValues, Draft extends FieldValues, Views extends ViewAccounts>({
  controller: { state, takeOutcome }, views: { accounts }, setViews, read,
  form: { reset, setError, setFocus }, clock, blankValues, accountId,
  serverFields, fieldMessages, entryField, successNotice, refresh,
}: OrchestrationArgs<Payload, Draft, Views>) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [readFailure, setReadFailure] = useState(false);
  const [rejection, setRejection] = useState<TerminalTransactionFailure>();
  const [notice, setNotice] = useState<string>();
  const [focusTarget, setFocusTarget] = useState<FocusTarget<Draft>>();
  const entered = useRef(false);
  const intent = state.phase === "pending" || state.phase === "unresolved" ? state.intent : undefined;
  const outcome = state.phase === "settled" ? state.outcome : undefined;
  const locked = busy || Boolean(intent);
  const failure = state.phase === "unresolved" ? state.failure : rejection;

  useEffect(() => {
    if (entered.current) return;
    entered.current = true;
    if (!locked && !outcome) setFocus(entryField);
  }, [locked, outcome, setFocus, entryField]);
  useEffect(() => {
    if (!locked && focusTarget) setFocus(focusTarget.field);
  }, [locked, focusTarget, setFocus]);

  const reloadViews = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    setReadFailure(false);
    try { setViews(await read()); }
    catch { setReadFailure(true); }
    finally { busyRef.current = false; setBusy(false); }
  }, [read, setViews]);

  function prepareSubmit() {
    if (busyRef.current || intent) return false;
    setRejection(undefined); setNotice(undefined); setFocusTarget(undefined);
    return true;
  }

  useEffect(() => {
    let mounted = true;
    void Promise.resolve().then(() => {
      if (!mounted) return;
      const outcome = takeOutcome();
      if (!outcome) return;
      if (outcome.kind === "success") {
        const now = clock();
        const usedAccountId = accountId(outcome.payload);
        reset(blankValues(now, accounts.some((account) => account.id === usedAccountId) ? usedAccountId : ""));
        setRejection(undefined); setNotice(successNotice); refresh();
        void reloadViews();
      } else {
        reset(outcome.draft);
        const { failure } = outcome;
        setRejection(failure);
        if (failure.kind === "validation") {
          let first: FieldPath<Draft> | undefined;
          for (const [serverField, formField] of serverFields) {
            if (!failure.fieldErrors[serverField]?.length) continue;
            first ??= formField;
            setError(formField, { type: "server", message: fieldMessages[formField] });
          }
          if (first) setFocusTarget({ field: first });
        }
      }
    });
    return () => { mounted = false; };
  }, [outcome, takeOutcome, clock, reset, setError, refresh, reloadViews, accounts, blankValues, accountId, serverFields, fieldMessages, successNotice]);

  return { busy, locked, readFailure, failure, notice, reloadViews, prepareSubmit };
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import type { TransactionPageResponse, TransactionFilterOptionsResponse } from "@/lib/api/generated/ledger";
import { APIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { readTransactionPage, readTransactionFilterOptions } from "@/features/transactions/api/browser";
import { parseTransactionQuery, transactionFilterQuery, transactionPageQuery, transactionQueryKey } from "./query";
import { invalidTransactionQuery, type TransactionListInitial, type TransactionListState } from "./transaction-list-state";
import { TransactionListView } from "./transaction-list-view";

type Readers = {
  readPage?: (query: string, signal?: AbortSignal) => Promise<TransactionPageResponse>;
  readOptions?: (signal?: AbortSignal) => Promise<TransactionFilterOptionsResponse>;
  navigate?: (query: string) => void;
};
function navigateQuery(query: string) {
  window.history.pushState(null, "", `/transactions${query ? `?${query}` : ""}`);
}

export function TransactionListContent({ initial, ...readers }: { initial: TransactionListInitial } & Readers) {
  const params = useSearchParams();
  const query = transactionQueryKey(new URLSearchParams(params.toString()));
  const [initialQuery, setInitialQuery] = useState<string | undefined>(initial.query);
  const [sessionReset, setSessionReset] = useState(false);
  // The first server snapshot is only for hydration, never a Back/Forward cache.
  if (initialQuery !== undefined && query !== initialQuery) setInitialQuery(undefined);
  useEffect(() => subscribeBrowserSessionReset(() => setSessionReset(true)), []);
  if (sessionReset) return <p role="status">เซสชันสิ้นสุดแล้ว กำลังกลับไปหน้าเข้าสู่ระบบ</p>;
  return <TransactionQueryContent key={query} query={query} initial={query === initialQuery ? initial : undefined} {...readers} />;
}

function TransactionQueryContent({ query, initial, readPage = readTransactionPage, readOptions = readTransactionFilterOptions, navigate = navigateQuery }: { query: string; initial?: TransactionListInitial } & Readers) {
  const parsed = parseTransactionQuery(new URLSearchParams(query));
  const [values, setValues] = useState(parsed.values);
  const [attempt, setAttempt] = useState(0);
  const [pending, startTransition] = useTransition();
  const resultRef = useRef<HTMLHeadingElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<TransactionListState>(() => {
    if (!parsed.valid) return { kind: "error", failure: invalidTransactionQuery(parsed.invalidFields) };
    if (initial?.failure) return { kind: "error", failure: initial.failure };
    if (initial?.page && initial.options) return { kind: "ready", page: initial.page, options: initial.options };
    return { kind: "loading" };
  });

  useEffect(() => {
    if (!parsed.valid || (initial && attempt === 0)) return;
    const controller = new AbortController();
    Promise.all([readPage(parsed.query, controller.signal), readOptions(controller.signal)])
      .then(([page, options]) => {
        if (controller.signal.aborted) return;
        if (page.page !== Number(parsed.values.page) || page.pageSize !== Number(parsed.values.pageSize)) throw APIError.protocol(200);
        setState({ kind: "ready", page, options });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: "error", failure: presentAPIError(error) });
      });
    return () => controller.abort();
  }, [query, parsed.query, parsed.valid, parsed.values.page, parsed.values.pageSize, attempt, initial, readPage, readOptions]);

  useEffect(() => {
    if (state.kind === "error") failureRef.current?.focus();
    else if (state.kind === "ready" && (!initial || attempt > 0)) resultRef.current?.focus();
  }, [state.kind, initial, attempt]);

  function retry() {
    if (!parsed.valid) return;
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }
  function apply(next: string) {
    if (next === query) { retry(); return; }
    startTransition(() => navigate(next));
  }
  return <TransactionListView values={values} onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
    onRangeChange={(range) => setValues((current) => ({ ...current, ...range }))}
    state={state} pending={pending} canRetry={parsed.valid} resultRef={resultRef} failureRef={failureRef} invalidFields={state.kind === "error" ? Object.keys(state.failure.fieldErrors) : []}
    onApply={() => apply(transactionFilterQuery(values))} onReset={() => apply("")} onRetry={retry}
    onPage={(page) => apply(transactionPageQuery(new URLSearchParams(query), page))} />;
}

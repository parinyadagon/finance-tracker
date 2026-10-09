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
import { useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";

type Readers = {
  readPage?: (query: string, signal?: AbortSignal) => Promise<TransactionPageResponse>;
  readOptions?: (signal?: AbortSignal) => Promise<TransactionFilterOptionsResponse>;
  navigate?: (query: string) => void;
};
function navigateQuery(query: string) {
  window.history.pushState(null, "", `/transactions${query ? `?${query}` : ""}`);
}

type TransactionListContentProps = { initial: TransactionListInitial };

type TransactionListSnapshot = { source: TransactionListInitial; query?: string };

export function TransactionListContent({ initial, ...readers }: TransactionListContentProps & Readers) {
  const params = useSearchParams();
  const query = transactionQueryKey(new URLSearchParams(params.toString()));
  const [snapshot, setSnapshot] = useState<TransactionListSnapshot>({ source: initial, query: initial.query });
  const [sessionReset, setSessionReset] = useState(false);
  // Consume each server read once; never reuse it as a Back/Forward cache.
  if (snapshot.source !== initial) setSnapshot({ source: initial, query: initial.query });
  else if (snapshot.query !== undefined && query !== snapshot.query) setSnapshot({ source: initial });
  useEffect(() => subscribeBrowserSessionReset(() => setSessionReset(true)), []);
  if (sessionReset) return <p role="status">เซสชันสิ้นสุดแล้ว กำลังกลับไปหน้าเข้าสู่ระบบ</p>;
  return <TransactionQueryContent key={query} query={query} initial={query === snapshot.query ? initial : undefined} {...readers} />;
}

type TransactionQueryProps = { query: string; initial?: TransactionListInitial };

function TransactionQueryContent({ query, initial, readPage = readTransactionPage, readOptions = readTransactionFilterOptions, navigate = navigateQuery }: TransactionQueryProps & Readers) {
  const lifecycle = useTransactionLifecycle();
  const revision = lifecycle?.revision ?? 0;
  const [seenRevision, setSeenRevision] = useState(revision);
  const parsed = parseTransactionQuery(new URLSearchParams(query));
  const [values, setValues] = useState(parsed.values);
  const [attempt, setAttempt] = useState(0);
  const [pending, startTransition] = useTransition();
  const resultRef = useRef<HTMLHeadingElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const [loadedInitial, setLoadedInitial] = useState(initial);
  const [state, setState] = useState<TransactionListState>(() => {
    if (!parsed.valid) return { kind: "error", failure: invalidTransactionQuery(parsed.invalidFields) };
    if (initial?.failure) return { kind: "error", failure: initial.failure };
    if (initial?.page && initial.options) return { kind: "ready", page: initial.page, options: initial.options };
    return { kind: "loading" };
  });
  const previousKind = useRef(state.kind);
  if (initial && loadedInitial !== initial) {
    setLoadedInitial(initial);
    setAttempt(0);
    if (!parsed.valid) setState({ kind: "error", failure: invalidTransactionQuery(parsed.invalidFields) });
    else if (initial.failure) setState({ kind: "error", failure: initial.failure });
    else if (initial.page && initial.options) setState({ kind: "ready", page: initial.page, options: initial.options });
    else setState({ kind: "loading" });
  }
  // A confirmed lifecycle mutation invalidates the current read while keeping
  // this Container's unsent filter draft and popup identity intact.
  if (seenRevision !== revision) {
    setSeenRevision(revision);
    if (parsed.valid) {
      setState({ kind: "loading" });
      setAttempt((value) => value + 1);
    }
  }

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
    else if (state.kind === "ready" && (previousKind.current !== "ready" || attempt > 0)) resultRef.current?.focus();
    previousKind.current = state.kind;
  }, [state.kind, attempt]);

  function retry() {
    if (!parsed.valid) return;
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }
  function apply(next: string) {
    if (next === query) { retry(); return; }
    startTransition(() => navigate(next));
  }
  const visibleState = state.kind === "ready" && lifecycle?.deletedIDs.length ? { ...state, page: { ...state.page,
    items: state.page.items.filter((item) => !lifecycle.deletedIDs.includes(item.id)),
    total: (BigInt(state.page.total) - BigInt(state.page.items.filter((item) => lifecycle.deletedIDs.includes(item.id)).length)).toString(),
  } } : state;
  return <TransactionListView query={query} values={values} onDelete={lifecycle?.requestDelete} onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
    onRangeChange={(range) => setValues((current) => ({ ...current, ...range }))}
    state={visibleState} pending={pending} canRetry={parsed.valid} resultRef={resultRef} failureRef={failureRef} invalidFields={state.kind === "error" ? Object.keys(state.failure.fieldErrors) : []}
    onApply={() => apply(transactionFilterQuery(values))} onReset={() => apply("")} onRetry={retry}
    onPage={(page) => apply(transactionPageQuery(new URLSearchParams(query), page))} />;
}

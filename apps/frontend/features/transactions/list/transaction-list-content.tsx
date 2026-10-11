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
import type { TransactionSnapshot } from "@/features/transactions/lifecycle/transaction-read-state";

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
type ReadyKind = { kind: "ready" };
type ReadyList = Extract<TransactionListState, ReadyKind>;
type ReadySnapshot = { kind: "ready"; snapshot: TransactionSnapshot<ReadyList> };
type ListReadState = Exclude<TransactionListState, ReadyList> | ReadySnapshot;

function TransactionQueryContent({ query, initial, readPage = readTransactionPage, readOptions = readTransactionFilterOptions, navigate = navigateQuery }: TransactionQueryProps & Readers) {
  const lifecycle = useTransactionLifecycle();
  const revision = lifecycle?.revision ?? 0;
  const reconcile = lifecycle?.reconcile;
  const currentSnapshot = lifecycle?.currentSnapshot;
  const admittedInitial = revision === 0 ? initial : undefined;
  const [seenRevision, setSeenRevision] = useState(revision);
  const parsed = parseTransactionQuery(new URLSearchParams(query));
  const [values, setValues] = useState(parsed.values);
  const [attempt, setAttempt] = useState(0);
  const [pending, startTransition] = useTransition();
  const resultRef = useRef<HTMLHeadingElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const [loadedInitial, setLoadedInitial] = useState(admittedInitial);
  const [state, setState] = useState<ListReadState>(() => {
    if (!parsed.valid) return { kind: "error", failure: invalidTransactionQuery(parsed.invalidFields) };
    if (admittedInitial?.failure) return { kind: "error", failure: admittedInitial.failure };
    if (admittedInitial?.page && admittedInitial.options) return { kind: "ready", snapshot: { kind: "initial", value: { kind: "ready", page: admittedInitial.page, options: admittedInitial.options } } };
    return { kind: "loading" };
  });
  const previousKind = useRef(state.kind);
  if (admittedInitial && loadedInitial !== admittedInitial) {
    setLoadedInitial(admittedInitial);
    setAttempt(0);
    if (!parsed.valid) setState({ kind: "error", failure: invalidTransactionQuery(parsed.invalidFields) });
    else if (admittedInitial.failure) setState({ kind: "error", failure: admittedInitial.failure });
    else if (admittedInitial.page && admittedInitial.options) setState({ kind: "ready", snapshot: { kind: "initial", value: { kind: "ready", page: admittedInitial.page, options: admittedInitial.options } } });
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
    if (!parsed.valid || (admittedInitial && attempt === 0)) return;
    const controller = new AbortController();
    const read = async (): Promise<ReadyList> => {
      const [page, options] = await Promise.all([readPage(parsed.query, controller.signal), readOptions(controller.signal)]);
      if (page.page !== Number(parsed.values.page) || page.pageSize !== Number(parsed.values.pageSize)) throw APIError.protocol(200);
      return { kind: "ready", page, options };
    };
    const commit = (snapshot: TransactionSnapshot<ReadyList>) => setState({ kind: "ready", snapshot });
    const request = reconcile ? reconcile({ signal: controller.signal, read, commit }) : read().then((value) => {
      if (!controller.signal.aborted) commit({ kind: "initial", value });
    });
    void request.catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ kind: "error", failure: presentAPIError(error) });
    });
    return () => controller.abort();
  }, [query, parsed.query, parsed.valid, parsed.values.page, parsed.values.pageSize, attempt, admittedInitial, readPage, readOptions, reconcile]);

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
  const visibleState: TransactionListState = state.kind === "ready"
    ? (currentSnapshot ? currentSnapshot(state.snapshot) : state.snapshot.value) ?? { kind: "loading" }
    : state;
  return <TransactionListView query={query} values={values} onDelete={lifecycle?.requestDelete} onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
    onRangeChange={(range) => setValues((current) => ({ ...current, ...range }))}
    state={visibleState} pending={pending} canRetry={parsed.valid} resultRef={resultRef} failureRef={failureRef} invalidFields={state.kind === "error" ? Object.keys(state.failure.fieldErrors) : []}
    onApply={() => apply(transactionFilterQuery(values))} onReset={() => apply("")} onRetry={retry}
    onPage={(page) => apply(transactionPageQuery(new URLSearchParams(query), page))} />;
}

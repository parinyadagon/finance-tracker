"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { classifyTransactionFailure, type TerminalTransactionFailure } from "./transaction-failure";

type Failure = ReturnType<typeof classifyTransactionFailure>;
export function createTransactionIntent<Payload extends object, Draft extends object, Options>() {
  type IntentKey = { key: string };

  type SuccessfulOutcome = { kind: "success"; payload: Payload };

  type RejectedOutcome = { kind: "rejected"; draft: Draft; failure: TerminalTransactionFailure };

  type IntentProviderProps = { children: ReactNode };

  type Create = (payload: Payload, key: string) => Promise<unknown>;
  type Snapshot = { payload: Payload; draft: Draft; options: Options };
  type Intent = Snapshot & IntentKey;
  type Outcome = SuccessfulOutcome | RejectedOutcome;
  type Idle = { phase: "idle" };
  type Pending = { phase: "pending"; intent: Intent };
  type UnresolvedFailureKind = { kind: "unknown" | "conflict" };
  type Unresolved = { phase: "unresolved"; intent: Intent; failure: Extract<Failure, UnresolvedFailureKind> };
  type Settled = { phase: "settled"; outcome: Outcome };
  type State = Idle | Pending | Unresolved | Settled;
  type SuccessfulAttempt = { kind: "success" };
  type FailedAttempt = { kind: "failure"; failure: Failure };
  type AttemptResult = SuccessfulAttempt | FailedAttempt;
  type Controller = {
    state: State;
    start: (snapshot: Snapshot, create: Create) => Promise<void>;
    retry: (create: Create) => Promise<void>;
    takeOutcome: () => Outcome | undefined;
  };
  function beginIntent(snapshot: Snapshot, key: string): Pending {
    return { phase: "pending", intent: { ...snapshot, payload: Object.freeze({ ...snapshot.payload }), draft: { ...snapshot.draft }, key } };
  }
  function completeAttempt({ intent }: Pending, result: AttemptResult): Settled | Unresolved {
    if (result.kind === "success") return { phase: "settled", outcome: { kind: "success", payload: intent.payload } };
    const { failure } = result;
    if (failure.kind === "validation" || failure.kind === "rejected") {
      return { phase: "settled", outcome: { kind: "rejected", draft: intent.draft, failure } };
    }
    return { phase: "unresolved", intent, failure };
  }
  const Context = createContext<Controller | undefined>(undefined);
  function Provider({ children }: IntentProviderProps) {
    const [state, setState] = useState<State>({ phase: "idle" });
    const current = useRef(state);
    const generation = useRef(0);
    const invalidate = useCallback(() => { generation.current++; }, []);
    const update = useCallback((next: State) => { current.current = next; setState(next); }, []);
    useEffect(() => {
      const unsubscribe = subscribeBrowserSessionReset(() => {
        invalidate();
        update({ phase: "idle" });
      });
      return () => { unsubscribe(); invalidate(); };
    }, [update, invalidate]);
    const unresolved = state.phase === "pending" || state.phase === "unresolved";
    useEffect(() => {
      if (!unresolved) return;
      const warn = (event: BeforeUnloadEvent) => {
        if (current.current.phase !== "pending" && current.current.phase !== "unresolved") return;
        event.preventDefault();
      };
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }, [unresolved]);

    const attempt = useCallback(async (pending: Pending, create: Create, resolving: boolean) => {
      const startedGeneration = generation.current;
      update(pending);
      const { intent } = pending;
      try {
        await create(intent.payload, intent.key);
        if (generation.current !== startedGeneration) return;
        update(completeAttempt(pending, { kind: "success" }));
      } catch (error) {
        if (generation.current !== startedGeneration) return;
        const failure = classifyTransactionFailure(error, resolving);
        update(completeAttempt(pending, { kind: "failure", failure }));
      }
    }, [update]);
    const start = useCallback(async (snapshot: Snapshot, create: Create) => {
      if (current.current.phase !== "idle") return;
      await attempt(beginIntent(snapshot, crypto.randomUUID()), create, false);
    }, [attempt]);
    const retry = useCallback(async (create: Create) => {
      if (current.current.phase !== "unresolved") return;
      await attempt({ phase: "pending", intent: current.current.intent }, create, true);
    }, [attempt]);
    const takeOutcome = useCallback(() => {
      if (current.current.phase !== "settled") return;
      const { outcome } = current.current;
      update({ phase: "idle" });
      return outcome;
    }, [update]);
    return <Context value={{ state, start, retry, takeOutcome }}>{children}</Context>;
  }

  function useIntent() {
    const controller = useContext(Context);
    if (!controller) throw new Error("Transaction intent provider is required");
    return controller;
  }

  return { Provider, useIntent };
}

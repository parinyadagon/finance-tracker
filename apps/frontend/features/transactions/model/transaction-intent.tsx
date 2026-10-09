"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { classifyTransactionFailure } from "./transaction-failure";

type Failure = ReturnType<typeof classifyTransactionFailure>;
// Each operation gets an independent context with the same session/retry protocol.
export function createTransactionIntent<Payload extends object, Draft extends object, Options>() {
  type IntentKey = { key: string };

  type SuccessfulOutcome = { kind: "success"; payload: Payload };

  type RejectedOutcome = { kind: "rejected"; draft: Draft; failure: Failure };

  type IntentProviderProps = { children: ReactNode };

  type Create = (payload: Payload, key: string) => Promise<unknown>;
  type Snapshot = { payload: Payload; draft: Draft; options: Options };
  type Intent = Snapshot & IntentKey;
  type Outcome = SuccessfulOutcome | RejectedOutcome;
  type State = { pending: boolean; intent?: Intent; failure?: Failure; outcome?: Outcome };
  type Controller = {
    state: State;
    start: (snapshot: Snapshot, create: Create) => Promise<void>;
    retry: (create: Create) => Promise<void>;
    takeOutcome: () => Outcome | undefined;
  };
  const Context = createContext<Controller | undefined>(undefined);
  function Provider({ children }: IntentProviderProps) {
    const [state, setState] = useState<State>({ pending: false });
    const current = useRef(state);
    const generation = useRef(0);
    const invalidate = useCallback(() => { generation.current++; }, []);
    const update = useCallback((next: State) => { current.current = next; setState(next); }, []);
    useEffect(() => {
      const unsubscribe = subscribeBrowserSessionReset(() => {
        invalidate();
        update({ pending: false });
      });
      return () => { unsubscribe(); invalidate(); };
    }, [update, invalidate]);
    const unresolved = Boolean(state.intent);
    useEffect(() => {
      if (!unresolved) return;
      const warn = (event: BeforeUnloadEvent) => {
        if (!current.current.intent) return;
        event.preventDefault();
      };
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }, [unresolved]);

    const attempt = useCallback(async (intent: Intent, create: Create, resolving: boolean) => {
      const startedGeneration = generation.current;
      update({ pending: true, intent });
      try {
        await create(intent.payload, intent.key);
        if (generation.current !== startedGeneration) return;
        update({ pending: false, outcome: { kind: "success", payload: intent.payload } });
      } catch (error) {
        if (generation.current !== startedGeneration) return;
        const failure = classifyTransactionFailure(error, resolving);
        if (failure.kind === "validation" || failure.kind === "rejected") {
          update({ pending: false, outcome: { kind: "rejected", draft: intent.draft, failure } });
        } else update({ pending: false, intent, failure });
      }
    }, [update]);
    const start = useCallback(async (snapshot: Snapshot, create: Create) => {
      if (current.current.pending || current.current.intent || current.current.outcome) return;
      const intent = { ...snapshot, payload: Object.freeze({ ...snapshot.payload }), draft: { ...snapshot.draft }, key: crypto.randomUUID() };
      await attempt(intent, create, false);
    }, [attempt]);
    const retry = useCallback(async (create: Create) => {
      if (current.current.pending || !current.current.intent) return;
      await attempt(current.current.intent, create, true);
    }, [attempt]);
    const takeOutcome = useCallback(() => {
      const outcome = current.current.outcome;
      if (outcome) update({ pending: false });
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

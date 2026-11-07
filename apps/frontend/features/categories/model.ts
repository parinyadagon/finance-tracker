import type { ManagedCategoryResponse } from "@/lib/api/generated/ledger";

export type ManagedCategory = Readonly<ManagedCategoryResponse>;
export type CategoryManagement = Readonly<CategoryList>;
type CategoryList = { categories: readonly ManagedCategory[] };
export type CategoryType = "income" | "expense";
export type CategoryAction = "archive" | "unarchive" | "delete";
export type CreateIntent = { kind: "create"; type: CategoryType };
export type EditIntent = { kind: "edit"; base: ManagedCategory };
export type LifecycleIntent = { kind: CategoryAction; base: ManagedCategory };
export type CategoryIntent = CreateIntent | EditIntent | LifecycleIntent;
type Ready = { kind: "ready" };
type Pending = { kind: "pending" };
export type Recovery = { kind: "recovery"; reason: "conflict" | "unknown" | "missing"; read: "required" | "pending" | "failed" | "observed" };
type Phase = Ready | Pending | Recovery;
export type CategoryFailure = { message: string; requestId?: string; rename?: boolean };
type Closed = { kind: "closed" };
type Open = { kind: "open"; intent: CategoryIntent; phase: Phase; failure?: CategoryFailure };
export type Workspace = Closed | Open;
type Select = { kind: "select"; intent: CategoryIntent };
type Close = { kind: "close" };
type SetPhase = { kind: "phase"; phase: Phase; failure?: CategoryFailure };
type Reject = { kind: "reject"; failure: CategoryFailure };
export type WorkspaceEvent = Select | Close | SetPhase | Reject;

export function workspaceReducer(state: Workspace, event: WorkspaceEvent): Workspace {
  switch (event.kind) {
    case "select": return { kind: "open", intent: event.intent, phase: { kind: "ready" } };
    case "close": return { kind: "closed" };
    case "phase": return state.kind === "closed" ? state : { ...state, phase: event.phase, failure: event.failure ?? state.failure };
    case "reject": return state.kind === "closed" ? state : { ...state, phase: { kind: "ready" }, failure: event.failure };
  }
}

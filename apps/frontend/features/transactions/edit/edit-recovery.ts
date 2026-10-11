import type { PresentedAPIError } from "@/lib/api/error-presenter";
import type { TransactionDetailResponse, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { matchesDraft, matchesEdit, type EditFormInput, type TransactionEditSnapshot } from "./edit-schema";

type Unloaded = { kind: "unloaded"; failure?: PresentedAPIError };
type Ready = { kind: "ready"; snapshot: TransactionEditSnapshot; candidate?: Readonly<UpdateTransactionRequest>; notice?: string; failure?: PresentedAPIError };
type ReadRequired = { kind: "read-required"; snapshot: TransactionEditSnapshot; candidate: Readonly<UpdateTransactionRequest>; failure?: PresentedAPIError };
type Comparing = { kind: "comparing"; snapshot: TransactionEditSnapshot; latest: TransactionEditSnapshot; candidate?: Readonly<UpdateTransactionRequest>; failure?: PresentedAPIError };
type Saved = { kind: "saved"; snapshot: TransactionEditSnapshot; result: TransactionDetailResponse; latest?: TransactionEditSnapshot; failure?: PresentedAPIError };
type Readable = Unloaded | Ready | ReadRequired | Comparing;
type Reading = { kind: "reading"; source: Readable };
type Updating = { kind: "updating"; snapshot: TransactionEditSnapshot; command: Readonly<UpdateTransactionRequest> };
type Returning = { kind: "returning"; source: Saved };
type SessionEnded = { kind: "session-ended" };
type EditRecovery = Readable | Reading | Updating | Saved | Returning | SessionEnded;

type Conflict = { kind: "conflict"; failure: PresentedAPIError; latest?: TransactionEditSnapshot };
type Uncertain = { kind: "uncertain"; failure: PresentedAPIError };
type Rejected = { kind: "rejected"; failure: PresentedAPIError };
type UpdateFailure = Conflict | Uncertain | Rejected;
type ReadStarted = { kind: "read-started" };
type ReadSucceeded = { kind: "read-succeeded"; current: TransactionEditSnapshot };
type ReadFailed = { kind: "read-failed"; failure: PresentedAPIError };
type UpdateStarted = { kind: "update-started"; command: UpdateTransactionRequest };
type UpdateConfirmed = { kind: "update-confirmed"; result: TransactionDetailResponse };
type UpdateFailed = { kind: "update-failed"; outcome: UpdateFailure };
type AcceptLatestStarted = { kind: "accept-latest-started"; draft: Partial<EditFormInput> };
type ReturnStarted = { kind: "return-started" };
type ReturnFailed = { kind: "return-failed"; failure: PresentedAPIError };
type ReturnFinished = { kind: "return-finished" };
type LatestReplaced = { kind: "latest-replaced" };
type SessionReset = { kind: "session-reset" };
type EditRecoveryEvent = ReadStarted | ReadSucceeded | ReadFailed | UpdateStarted | UpdateConfirmed | UpdateFailed
  | AcceptLatestStarted | ReturnStarted | ReturnFailed | ReturnFinished | LatestReplaced | SessionReset;
type InitialRecovery = { snapshot?: TransactionEditSnapshot; failure?: PresentedAPIError };
type RecoveryProjection = {
  snapshot?: TransactionEditSnapshot; failure?: PresentedAPIError; notice?: string; latest?: TransactionEditSnapshot;
  busy: boolean; reading: boolean; blocked: boolean; saved: boolean; showReload: boolean; sessionEnded: boolean; canUseLatest: boolean;
};

export function initialRecovery(initial: InitialRecovery): EditRecovery {
  return initial.snapshot ? { kind: "ready", snapshot: initial.snapshot, failure: initial.failure }
    : { kind: "unloaded", failure: initial.failure };
}

function canAcceptLatest(state: Comparing, draft: Partial<EditFormInput> | undefined) {
  return Boolean(state.candidate && draft && state.latest.transaction.version > state.candidate.version
    && matchesEdit(state.candidate, state.latest.transaction) && matchesDraft(draft, state.snapshot.transaction, state.latest.transaction));
}

export function editRecoveryReducer(state: EditRecovery, event: EditRecoveryEvent): EditRecovery {
  if (state.kind === "session-ended") return state;
  switch (event.kind) {
    case "session-reset": return { kind: "session-ended" };
    case "read-started": {
      switch (state.kind) {
        case "unloaded": return { kind: "reading", source: { kind: "unloaded" } };
        case "ready": return { kind: "reading", source: { kind: "ready", snapshot: state.snapshot, candidate: state.candidate } };
        case "read-required": return { kind: "reading", source: { kind: "read-required", snapshot: state.snapshot, candidate: state.candidate } };
        case "comparing": return { kind: "reading", source: { kind: "comparing", snapshot: state.snapshot, latest: state.latest, candidate: state.candidate } };
        case "reading": case "updating": case "saved": case "returning": return state;
        default: { const exhaustive: never = state; return exhaustive; }
      }
    }
    case "read-succeeded": {
      if (state.kind !== "reading") return state;
      const source = state.source;
      if (source.kind === "unloaded") return { kind: "ready", snapshot: event.current };
      if (event.current.transaction.version === source.snapshot.transaction.version) {
        return { kind: "ready", snapshot: event.current, candidate: source.candidate,
          notice: "ตรวจแล้วข้อมูลยังเป็น version เดิม ค่าที่กรอกยังอยู่ สามารถลองบันทึกอีกครั้งได้" };
      }
      return { kind: "comparing", snapshot: source.snapshot, latest: event.current, candidate: source.candidate };
    }
    case "read-failed": return state.kind === "reading" ? { ...state.source, failure: event.failure } : state;
    case "update-started": return state.kind === "ready"
      ? { kind: "updating", snapshot: state.snapshot, command: { ...event.command } } : state;
    case "update-confirmed": return state.kind === "updating"
      ? { kind: "returning", source: { kind: "saved", snapshot: state.snapshot, result: event.result } } : state;
    case "update-failed": {
      if (state.kind !== "updating") return state;
      const outcome = event.outcome;
      switch (outcome.kind) {
        case "conflict": return outcome.latest
          ? { kind: "comparing", snapshot: state.snapshot, latest: outcome.latest, candidate: state.command, failure: outcome.failure }
          : { kind: "read-required", snapshot: state.snapshot, candidate: state.command, failure: outcome.failure };
        case "uncertain": return { kind: "read-required", snapshot: state.snapshot, candidate: state.command, failure: outcome.failure };
        case "rejected": return { kind: "ready", snapshot: state.snapshot, candidate: state.command, failure: outcome.failure };
        default: { const exhaustive: never = outcome; return exhaustive; }
      }
    }
    case "accept-latest-started": return state.kind === "comparing" && canAcceptLatest(state, event.draft)
      ? { kind: "returning", source: { kind: "saved", snapshot: state.snapshot, result: state.latest.transaction, latest: state.latest } } : state;
    case "return-started": return state.kind === "saved"
      ? { kind: "returning", source: { kind: "saved", snapshot: state.snapshot, result: state.result, latest: state.latest } } : state;
    case "return-failed": return state.kind === "returning" ? { ...state.source, failure: event.failure } : state;
    case "return-finished": return state.kind === "returning" ? state.source : state;
    case "latest-replaced": {
      if (state.kind === "comparing") return { kind: "ready", snapshot: state.latest };
      if (state.kind === "saved" && state.latest) return { kind: "saved", snapshot: state.latest, result: state.result };
      return state;
    }
    default: { const exhaustive: never = event; return exhaustive; }
  }
}

export function projectRecovery(state: EditRecovery, draft?: Partial<EditFormInput>): RecoveryProjection {
  const idle = { busy: false, reading: false, blocked: false, saved: false, showReload: true, sessionEnded: false, canUseLatest: false };
  switch (state.kind) {
    case "unloaded": return { ...idle, failure: state.failure };
    case "ready": return { ...idle, snapshot: state.snapshot, failure: state.failure, notice: state.notice };
    case "read-required": return { ...idle, snapshot: state.snapshot, failure: state.failure, blocked: true };
    case "comparing": return { ...idle, snapshot: state.snapshot, latest: state.latest, failure: state.failure, blocked: true,
      canUseLatest: canAcceptLatest(state, draft) };
    case "saved": return { ...idle, snapshot: state.snapshot, latest: state.latest, failure: state.failure,
      busy: true, blocked: true, saved: true, showReload: false };
    case "reading": return { ...projectRecovery(state.source, draft), busy: true, reading: true };
    case "updating": return { ...idle, snapshot: state.snapshot, busy: true, reading: true };
    case "returning": return { ...projectRecovery(state.source, draft), reading: true };
    case "session-ended": return { ...idle, sessionEnded: true };
    default: { const exhaustive: never = state; return exhaustive; }
  }
}

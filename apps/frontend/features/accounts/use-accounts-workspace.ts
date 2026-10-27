"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useLayoutEffect, useRef, useState, type SubmitEvent } from "react";
import { useController, useForm } from "react-hook-form";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";
import { useTransactionLifecycle, useTransactionViews } from "@/features/transactions/client";
import * as api from "@/features/accounts/api/browser";
import type { AccountFailure } from "./account-form-dialog";
import { minorToBahtInput } from "./adapters";
import { observeAccount, sameAccount, type AccountAction, type AccountChoice, type AccountManagement, type ManagedAccount } from "./model";
import { accountFormSchema, type AccountFormInput, type AccountFormValues } from "./schema";

const serverFields = [["name", "name"], ["type", "type"], ["openingBalanceMinor", "openingBalance"], ["trackingStartDate", "trackingStartDate"]] as const;
const fieldMessages: Record<string, Record<string, string>> = {
  name: { invalid: "ชื่อบัญชีต้องมี 1–80 ตัวอักษร", duplicate: "ชื่อบัญชีนี้ถูกใช้แล้ว" },
  type: { invalid: "กรุณาเลือกประเภทบัญชี" },
  openingBalanceMinor: { invalid: "ยอดตั้งต้นไม่ถูกต้อง", locked: "แก้ยอดตั้งต้นไม่ได้หลังบัญชีมีธุรกรรม" },
  trackingStartDate: { invalid: "วันที่เริ่มติดตามไม่ถูกต้อง", locked: "แก้วันที่เริ่มติดตามไม่ได้หลังบัญชีมีธุรกรรม" },
};

function blankValues(today: string): AccountFormInput {
  return { name: "", type: "", openingBalance: "0.00", trackingStartDate: today };
}
function accountValues(account: ManagedAccount): AccountFormInput {
  return { name: account.name, type: account.type === "bank" ? "bank" : account.type === "e_wallet" ? "e_wallet" : "cash", openingBalance: minorToBahtInput(account.openingBalanceMinor), trackingStartDate: account.trackingStartDate };
}

type CreateEditor = { kind: "create" };
type EditEditor = { kind: "edit"; account: ManagedAccount };
type Editor = CreateEditor | EditEditor;
type Selection = { account?: ManagedAccount; trigger: HTMLButtonElement };
type DisplayedDialog = "closed" | "editor" | "lifecycle" | "rename" | "discard";
type Recovery = { kind: "needs-read" | "checking" | "await-current" | "observed"; original?: ManagedAccount };
type Attempt = { token: number; generation: number };
type FocusTarget = { field: keyof AccountFormInput };
type Rename = { account: ManagedAccount };
export type AccountsWorkspaceArgs = {
  initialManagement: AccountManagement; today: string;
  create?: typeof api.createAccount; update?: typeof api.updateAccount;
  read?: () => Promise<AccountManagement>; archive?: typeof api.archiveAccount;
  unarchive?: typeof api.unarchiveAccount; remove?: typeof api.deleteAccount; rename?: typeof api.updateArchivedAccount;
};

export function useAccountsWorkspace({ initialManagement, today, create = api.createAccount, update = api.updateAccount, read = api.readBrowserManagedAccounts,
  archive = api.archiveAccount, unarchive = api.unarchiveAccount, remove = api.deleteAccount, rename = api.updateArchivedAccount }: AccountsWorkspaceArgs) {
  const lifecycle = useTransactionLifecycle();
  const management = useTransactionViews({ initialViews: initialManagement, read });
  const [editor, setEditor] = useState<Editor>();
  const [displayed, setDisplayed] = useState<DisplayedDialog>("closed");
  const [nextSelection, setNextSelection] = useState<Selection>();
  const [choice, setChoice] = useState<AccountChoice>();
  const [renameDraft, setRenameDraft] = useState<Rename>();
  const [recovery, setRecovery] = useState<Recovery>();
  const [failure, setFailure] = useState<AccountFailure>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [focusTarget, setFocusTarget] = useState<FocusTarget>();
  const command = useRef<number | undefined>(undefined);
  const operation = useRef(0);
  const session = useRef(0);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const fallbackFocus = useRef<HTMLHeadingElement | null>(null);
  const nameInput = useRef<HTMLInputElement | null>(null);
  const pendingFocus = useRef(false);
  const form = useForm<AccountFormInput, unknown, AccountFormValues>({ resolver: zodResolver(accountFormSchema), defaultValues: blankValues(today), shouldFocusError: false });
  const renameForm = useForm<AccountFormInput, unknown, AccountFormValues>({ resolver: zodResolver(accountFormSchema), defaultValues: blankValues(today), shouldFocusError: false });
  const visibleForm = displayed === "rename" ? renameForm : form;
  const primaryDirty = form.formState.isDirty;
  const { field: { ref: typeInputRef, ...typeBinding } } = useController({ control: visibleForm.control, name: "type" });
  const { field: dateBinding } = useController({ control: visibleForm.control, name: "trackingStartDate" });
  const nameBinding = visibleForm.register("name");
  const locked = busy || refreshing;
  const current = management.state.kind === "ready" ? management.state.value : undefined;
  const original = recovery?.original;
  const latest = recovery?.kind === "observed" && current && original ? observeAccount(current, original.id) : undefined;
  const recoveryReady = recovery?.kind === "observed" && Boolean(current);

  function finalFocus() { return trigger.current?.isConnected && !trigger.current.disabled ? trigger.current : fallbackFocus.current; }
  function close() {
    if (command.current !== undefined || refreshing) return;
    setDisplayed("closed");
  }
  useEffect(() => subscribeBrowserSessionReset(() => {
    session.current++; operation.current++; command.current = undefined;
    setDisplayed("closed"); setEditor(undefined); setNextSelection(undefined); setChoice(undefined); setRenameDraft(undefined);
    setRecovery(undefined); setFailure(undefined); setNotice(undefined); setBusy(false); setRefreshing(false); setFocusTarget(undefined);
    trigger.current = null; nameInput.current = null; pendingFocus.current = false; form.reset(blankValues(today)); renameForm.reset(blankValues(today));
  }), [form, renameForm, today]);
  useLayoutEffect(() => {
    if ((displayed === "editor" || displayed === "rename") && !locked && focusTarget) visibleForm.setFocus(focusTarget.field);
  }, [displayed, locked, focusTarget, visibleForm]);
  useEffect(() => {
    if (displayed === "closed" && !locked && pendingFocus.current) { pendingFocus.current = false; finalFocus()?.focus(); }
  }, [displayed, locked]);
  useEffect(() => {
    if (recovery?.kind !== "await-current") return;
    const generation = session.current, token = operation.current;
    void Promise.resolve().then(() => {
      if (generation === session.current && token === operation.current && management.getCurrent()) setRecovery({ kind: "observed", original: recovery.original });
    });
  }, [recovery, management]);

  function selectAccount(account?: ManagedAccount) {
    setEditor(account ? { kind: "edit", account } : { kind: "create" });
    setRecovery(undefined); setFailure(undefined); setNotice(undefined); setFocusTarget({ field: "name" });
    form.reset(account ? accountValues(account) : blankValues(today)); setDisplayed("editor");
  }
  function requestAccount(account: ManagedAccount | undefined, source: HTMLButtonElement) {
    if (command.current !== undefined || locked || !management.getCurrent()) return;
    trigger.current = source;
    if (recovery) { setDisplayed(choice ? "lifecycle" : renameDraft ? "rename" : "editor"); return; }
    if (editor && (editor.kind === "edit" ? editor.account.id : undefined) === account?.id) { setDisplayed("editor"); return; }
    if (editor && primaryDirty) { setNextSelection({ account, trigger: source }); setDisplayed("discard"); return; }
    selectAccount(account);
  }
  function requestAction(action: AccountAction, account: ManagedAccount, source: HTMLButtonElement) {
    if (command.current !== undefined || locked || !management.getCurrent()) return;
    trigger.current = source;
    if (recovery) { setDisplayed(choice ? "lifecycle" : renameDraft ? "rename" : "editor"); return; }
    const snapshot = management.getCurrent();
    const target = snapshot?.accounts.find((item) => item.id === account.id);
    if (!snapshot || !target) return;
    setChoice({ action, account: target, asOf: snapshot.asOf }); setFailure(undefined); setNotice(undefined); setDisplayed("lifecycle");
  }
  function claim() {
    if (command.current !== undefined || refreshing) return;
    const token = ++operation.current;
    command.current = token; setBusy(true);
    return { token, generation: session.current };
  }
  function active(attempt: Attempt) { return attempt.generation === session.current && attempt.token === operation.current; }
  function release(attempt: Attempt) { if (active(attempt)) { command.current = undefined; setBusy(false); } }
  function requireLatest(account?: ManagedAccount, requestId?: string, reason: "unknown" | "changed" | "missing" = "unknown") {
    setRecovery({ kind: "needs-read", original: account });
    const message = reason === "changed" ? "ข้อมูลถูกแก้จากอุปกรณ์อื่น กรุณาตรวจข้อมูลล่าสุดก่อนตัดสินใจใหม่ ค่าที่กรอกยังอยู่"
      : reason === "missing" ? "บัญชีนี้ไม่พร้อมใช้งาน กรุณาตรวจสถานะล่าสุด ค่าที่กรอกยังอยู่"
      : "ยังยืนยันผลไม่ได้ กรุณาตรวจสถานะบัญชีก่อนตัดสินใจใหม่ ค่าที่กรอกยังอยู่";
    setFailure({ message, requestId, uncertain: reason === "unknown" });
  }
  async function acknowledge(message: string, attempt: Attempt) {
    pendingFocus.current = true;
    setRecovery(undefined); setFailure(undefined); setDisplayed("closed"); setChoice(undefined); setRenameDraft(undefined); setNotice(message);
    try {
      if (lifecycle) await lifecycle.confirmedChange();
      else await management.reload();
    } catch {
      if (active(attempt)) setNotice(`${message} แต่โหลดรายการล่าสุดไม่ได้ กรุณาตรวจรายการล่าสุด`);
    }
  }
  async function refreshAccounts() {
    if (command.current !== undefined || refreshing) return;
    const attempt = { token: ++operation.current, generation: session.current };
    setRefreshing(true);
    const base = recovery?.original ?? (displayed === "lifecycle" ? choice?.account : displayed === "rename" ? renameDraft?.account : editor?.kind === "edit" ? editor.account : undefined);
    if (recovery || base) setRecovery({ kind: recovery?.kind === "await-current" ? "await-current" : "checking", original: base });
    try {
      const snapshot = await management.reload();
      if (!active(attempt) || !snapshot || management.getCurrent() !== snapshot) return;
      const observed = base ? observeAccount(snapshot, base.id) : undefined;
      const changed = base && observed && (observed.kind === "absent" || !sameAccount(base, observed.account));
      if (changed && recovery?.kind !== "await-current") {
        setRecovery({ kind: "await-current", original: base });
        if (lifecycle) {
          try { await lifecycle.confirmedChange(); } catch {}
        } else {
          await management.reload();
          if (active(attempt) && management.getCurrent()) setRecovery({ kind: "observed", original: base });
        }
      } else if (recovery || base) setRecovery({ kind: "observed", original: base });
      if (active(attempt)) setNotice("อ่านข้อมูลล่าสุดแล้ว ข้อมูลนี้ไม่ยืนยันว่าคำขอก่อนหน้าสำเร็จ กรุณาตัดสินใจใหม่");
    } catch (error) {
      if (active(attempt)) {
        if (recovery?.kind !== "await-current") setRecovery({ kind: "needs-read", original: base });
        const presented = presentAPIError(error); setFailure({ ...presented, uncertain: true });
      }
    } finally { if (active(attempt)) setRefreshing(false); }
  }
  async function save(values: AccountFormValues, attempt: Attempt) {
    if (!active(attempt) || recovery || !management.getCurrent()) return;
    const base = displayed === "rename" ? renameDraft?.account : editor?.kind === "edit" ? editor.account : undefined;
    const isRename = displayed === "rename";
    setFailure(undefined); setNotice(undefined); setFocusTarget(undefined);
    try {
      if (base?.archived) await rename(base.id, { version: base.version, name: values.name, type: values.type });
      else if (base) await update(base.id, { ...values, version: base.version });
      else await create(values);
      if (!active(attempt)) return;
      if (!isRename) { setEditor(undefined); form.reset(blankValues(today)); }
      await acknowledge(base ? "บันทึกการแก้ไขแล้ว" : "บัญชีเพิ่มแล้ว", attempt);
    } catch (error) {
      if (!active(attempt)) return;
      if (isAPIError(error) && error.kind === "http") {
        if (error.status === 409 || (error.status === 404 && base)) { requireLatest(base, error.requestId, error.status === 409 ? "changed" : "missing"); return; }
        let first: keyof AccountFormInput | undefined;
        for (const [serverField, field] of serverFields) {
          const code = error.fieldErrors[serverField]?.[0]; if (!code) continue;
          first ??= field; visibleForm.setError(field, { type: "server", message: fieldMessages[serverField]?.[code] ?? "ข้อมูลไม่ถูกต้อง" });
        }
        if (first) { setFocusTarget({ field: first }); return; }
      }
      const presented = presentAPIError(error);
      if (!isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408) requireLatest(base, presented.requestId);
      else setFailure(presented);
    }
  }
  async function confirm() {
    if (!choice || recovery || !management.getCurrent()) return;
    const attempt = claim(); if (!attempt) return;
    setFailure(undefined); setNotice(undefined);
    try {
      const { account, action } = choice;
      if (action === "archive") await archive(account.id, { version: account.version, acknowledgedBalanceMinor: account.balanceMinor });
      else if (action === "unarchive") await unarchive(account.id, { version: account.version });
      else await remove(account.id, { version: account.version });
      if (!active(attempt)) return;
      await acknowledge(action === "delete" ? "ลบบัญชีแล้ว" : action === "archive" ? "เก็บบัญชีแล้ว" : "นำบัญชีกลับมาใช้งานแล้ว", attempt);
    } catch (error) {
      if (!active(attempt)) return;
      const presented = presentAPIError(error);
      if (!isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408) { requireLatest(choice.account, presented.requestId); return; }
      if (error.status === 409 || error.status === 404) { requireLatest(choice.account, presented.requestId, error.status === 409 ? "changed" : "missing"); return; }
      const fields = error.fieldErrors;
      const message = fields.name?.includes("duplicate") ? "ชื่อบัญชีชนกับบัญชีที่ใช้งานอยู่ เปลี่ยนชื่อบัญชีที่เก็บไว้แล้วจึงนำกลับมาใช้งาน"
        : Object.values(fields).flat().includes("last_active") ? "ต้องมีบัญชีที่ใช้งานอย่างน้อยหนึ่งบัญชี"
        : Object.values(fields).flat().some((code) => code === "used" || code === "referenced") ? "บัญชีนี้มีประวัติหรือข้อมูลอ้างอิง จึงลบถาวรไม่ได้ คุณเลือกเก็บบัญชีได้จากรายการ"
        : presented.message;
      setFailure({ message, requestId: presented.requestId, nextAction: choice.action === "unarchive" && fields.name?.includes("duplicate") ? "rename" : undefined });
    } finally { release(attempt); }
  }
  function loadLatest() {
    const snapshot = management.getCurrent();
    if (!recoveryReady || !snapshot || command.current !== undefined || refreshing) return;
    if (!original) { setRecovery(undefined); setFailure(undefined); return; }
    const observed = observeAccount(snapshot, original.id);
    if (observed.kind === "absent") { setRecovery(undefined); setChoice(undefined); setDisplayed("closed"); setNotice("ไม่พบบัญชีในข้อมูลล่าสุด ค่าฟอร์มเดิมยังอยู่จนกว่าจะทิ้งข้อมูล"); return; }
    if (displayed === "lifecycle" && choice) {
      setChoice({ ...choice, account: observed.account, asOf: snapshot.asOf }); setRecovery(undefined); setFailure(undefined); return;
    }
    if (displayed === "rename" && renameDraft) { setRenameDraft({ ...renameDraft, account: observed.account }); renameForm.reset(accountValues(observed.account)); }
    else { setEditor({ kind: "edit", account: observed.account }); form.reset(accountValues(observed.account)); }
    setRecovery(undefined); setFailure(undefined); setFocusTarget({ field: "name" });
  }
  function openRename() {
    if (!choice || locked || recovery) return;
    setRenameDraft({ account: choice.account }); renameForm.reset(accountValues(choice.account));
    setDisplayed("rename"); setFailure(undefined); setFocusTarget({ field: "name" });
  }
  const editing = displayed === "rename" ? renameDraft?.account : editor?.kind === "edit" ? editor.account : undefined;
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (recovery || !management.getCurrent()) return;
    const attempt = claim(); if (!attempt) return;
    try {
      await visibleForm.handleSubmit((values) => save(values, attempt), (invalid) => {
        if (!active(attempt)) return;
        const field = (["name", "type", "openingBalance", "trackingStartDate"] as const).find((key) => invalid[key]); setFocusTarget(field ? { field } : undefined);
      })(event);
    } finally { release(attempt); }
  };
  return {
    view: { accounts: current?.accounts ?? [], readState: management.state.kind, open: displayed !== "closed", failure, notice, refreshing, isSubmitting: busy,
      selectionLocked: locked || !current, fallbackFocus, onRefresh: () => void refreshAccounts(), onCreate: (source: HTMLButtonElement) => requestAccount(undefined, source), onEdit: requestAccount, onAction: requestAction },
    editor: { open: displayed === "editor" || displayed === "rename", onOpenChange: (open: boolean) => { if (!open) close(); }, editing,
      failure, notice, errors: visibleForm.formState.errors, isSubmitting: busy, refreshing, blocked: Boolean(recovery), latest, latestReady: recoveryReady,
      nameBinding: { ...nameBinding, ref: (element: HTMLInputElement | null) => { nameBinding.ref(element); nameInput.current = element; } },
      balanceBinding: visibleForm.register("openingBalance"), typeBinding, typeInputRef, dateBinding, initialFocus: nameInput, finalFocus,
      onSubmit: submit, onRefresh: () => void refreshAccounts(), onLoadConflict: loadLatest },
    lifecycle: { open: displayed === "lifecycle", choice, failure, notice, pending: locked, blocked: Boolean(recovery), latest, latestReady: recoveryReady,
      finalFocus, onClose: close, onConfirm: () => void confirm(), onRefresh: () => void refreshAccounts(), onReconfirm: loadLatest, onRename: openRename },
    discard: { open: displayed === "discard", onCancel: () => { setNextSelection(undefined); setDisplayed("editor"); }, onDiscard: () => {
      if (!nextSelection || command.current !== undefined) return;
      trigger.current = nextSelection.trigger; selectAccount(nextSelection.account); setNextSelection(undefined);
    } },
  };
}

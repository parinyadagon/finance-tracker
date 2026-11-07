"use client";

import { useEffect, useLayoutEffect, useReducer, useRef, useState, type SubmitEvent } from "react";
import { useController, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { getBrowserSessionRevision, subscribeBrowserSessionReset } from "@/lib/api/browser";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";
import { useTransactionLifecycle, useTransactionViews } from "@/features/transactions/client";
import * as api from "@/features/categories/api/browser";
import { categoryColors, categoryFormSchema, categoryIcons, type CategoryFormInput, type CategoryMetadata } from "./schema";
import { workspaceReducer, type CategoryIntent, type CategoryManagement, type CategoryType, type ManagedCategory, type Workspace } from "./model";

const blank = (): CategoryFormInput => ({ name: "", color: categoryColors[0], icon: categoryIcons[0] });
const metadata = (base: ManagedCategory): CategoryFormInput => ({ name: base.name, color: base.color, icon: base.icon });
type Attempt = { operation: number; session: number };
type Selection = { type: CategoryType; archived: boolean };
type DiscardClose = { kind: "close" };
type DiscardAdopt = { kind: "adopt"; base: ManagedCategory };
type Discard = DiscardClose | DiscardAdopt;
export type CategoriesWorkspaceArgs = { initialManagement: CategoryManagement; read?: () => Promise<CategoryManagement>;
  create?: typeof api.createCategory; update?: typeof api.updateCategory; archive?: typeof api.archiveCategory;
  unarchive?: typeof api.unarchiveCategory; remove?: typeof api.deleteCategory };

export function useCategoriesWorkspace({ initialManagement, read = api.readBrowserManagedCategories, create = api.createCategory,
  update = api.updateCategory, archive = api.archiveCategory, unarchive = api.unarchiveCategory, remove = api.deleteCategory }: CategoriesWorkspaceArgs) {
  const lifecycle = useTransactionLifecycle();
  const management = useTransactionViews({ initialViews: initialManagement, read });
  const [workspace, dispatch] = useReducer(workspaceReducer, { kind: "closed" } satisfies Workspace);
  const [selection, setSelection] = useState<Selection>({ type: "income", archived: false });
  const [discard, setDiscard] = useState<Discard>();
  const [notice, setNotice] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [focusField, setFocusField] = useState<keyof CategoryFormInput>();
  const form = useForm<CategoryFormInput, unknown, CategoryMetadata>({ resolver: zodResolver(categoryFormSchema), defaultValues: blank(), shouldFocusError: false });
  const { field: colorBinding } = useController({ control: form.control, name: "color" });
  const { field: iconBinding } = useController({ control: form.control, name: "icon" });
  const command = useRef<Attempt | undefined>(undefined);
  const operation = useRef(0);
  const mounted = useRef(true);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const nameInput = useRef<HTMLInputElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const restoreFocus = useRef(false);
  const current = sessionEnded ? undefined : management.state.kind === "ready" ? management.state.value : undefined;
  const open = workspace.kind === "open";
  const intent = workspace.kind === "open" ? workspace.intent : undefined;
  const recovery = workspace.kind === "open" && workspace.phase.kind === "recovery" ? workspace.phase : undefined;
  const pending = workspace.kind === "open" && workspace.phase.kind === "pending";
  const locked = pending || refreshing;
  const isEditor = intent?.kind === "create" || intent?.kind === "edit";
  const base = intent && intent.kind !== "create" ? intent.base : undefined;
  const observed = recovery?.read === "observed" && current;
  const latest = observed && base ? observed.categories.find((item) => item.id === base.id) : undefined;
  const nameBinding = form.register("name");
  function finalFocus() { return trigger.current?.isConnected && !trigger.current.disabled ? trigger.current : heading.current; }
  function active(attempt: Attempt) { return mounted.current && command.current === attempt && attempt.operation === operation.current && attempt.session === getBrowserSessionRevision(); }
  function select(next: CategoryIntent, source?: HTMLButtonElement) {
    if (command.current || sessionEnded || !management.getCurrent()) return;
    operation.current++;
    if (source) trigger.current = source;
    form.reset(next.kind === "create" ? blank() : metadata(next.base));
    setFocusField("name"); setNotice(undefined); dispatch({ kind: "select", intent: next });
  }
  function close() {
    if (command.current || refreshing) return;
    if (isEditor && form.formState.isDirty || recovery) { setDiscard({ kind: "close" }); return; }
    operation.current++; restoreFocus.current = true; dispatch({ kind: "close" });
  }
  useEffect(() => {
    mounted.current = true;
    const unsubscribe = subscribeBrowserSessionReset(() => {
      operation.current++; command.current = undefined;
      setSessionEnded(true); dispatch({ kind: "close" }); setDiscard(undefined); setNotice(undefined); setRefreshing(false); form.reset(blank());
    });
    return () => { mounted.current = false; unsubscribe(); };
  }, [form]);
  useEffect(() => {
    if (!form.formState.isDirty && !recovery && !pending) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [form.formState.isDirty, recovery, pending]);
  useLayoutEffect(() => { if (open && isEditor && !locked && !discard && focusField) form.setFocus(focusField); }, [open, isEditor, locked, discard, focusField, form]);
  useEffect(() => { if (!open && restoreFocus.current) { restoreFocus.current = false; finalFocus()?.focus(); } }, [open]);
  function claim(): Attempt | undefined {
    if (command.current || sessionEnded || refreshing) return;
    const attempt = { operation: ++operation.current, session: getBrowserSessionRevision() };
    command.current = attempt; dispatch({ kind: "phase", phase: { kind: "pending" } }); return attempt;
  }
  function release(attempt: Attempt) { if (command.current === attempt) command.current = undefined; }
  async function committed(attempt: Attempt) {
    if (attempt.session !== getBrowserSessionRevision()) return;
    const refresh = lifecycle ? lifecycle.confirmedChange() : management.reload();
    if (active(attempt)) {
      form.reset(blank()); dispatch({ kind: "close" }); restoreFocus.current = true; setNotice("บันทึกหมวดแล้ว");
    }
    try { await refresh; }
    catch { if (active(attempt)) setNotice("บันทึกหมวดแล้ว แต่โหลดรายการล่าสุดไม่ได้ กรุณาตรวจรายการล่าสุด"); }
  }
  function rejected(error: unknown, attempt: Attempt, editor: boolean) {
    if (!active(attempt)) return;
    const presented = presentAPIError(error);
    if (!isAPIError(error) || error.kind !== "http" || error.status >= 500 || error.status === 408 || error.status === 409 || error.status === 404) {
      const reason = isAPIError(error) && error.kind === "http" && error.status === 409 ? "conflict" : isAPIError(error) && error.kind === "http" && error.status === 404 ? "missing" : "unknown";
      dispatch({ kind: "phase", phase: { kind: "recovery", reason, read: "required" }, failure: { message: reason === "conflict" ? "ข้อมูลถูกแก้จากอุปกรณ์อื่น ค่าที่กรอกยังอยู่ กรุณาอ่านข้อมูลล่าสุดก่อนตัดสินใจ" : reason === "missing" ? "ไม่พบหมวดนี้ กรุณาอ่านข้อมูลล่าสุด ค่าที่กรอกยังอยู่" : "ยังยืนยันผลคำขอไม่ได้ ค่าที่กรอกยังอยู่ ต้องอ่านข้อมูลล่าสุดก่อนตัดสินใจส่งคำขอใหม่", requestId: presented.requestId } });
      return;
    }
    const fields = error.fieldErrors;
    let first: keyof CategoryFormInput | undefined;
    if (editor) for (const field of ["name", "color", "icon"] as const) {
      const code = fields[field]?.[0]; if (!code) continue;
      first ??= field;
      form.setError(field, { type: "server", message: code === "duplicate" ? "ชื่อหมวดนี้ถูกใช้แล้วในประเภทเดียวกัน" : code === "protected" ? "หมวดระบบเปลี่ยนชื่อไม่ได้" : "ข้อมูลไม่ถูกต้อง กรุณาตรวจค่าที่ระบบรองรับ" });
    }
    setFocusField(first);
    const duplicate = fields.name?.includes("duplicate");
    const ineligible = Object.values(fields).flat().some((code) => ["used", "referenced"].includes(code));
    dispatch({ kind: "reject", failure: { message: duplicate ? "ชื่อชนกับหมวดที่ใช้งานในประเภทเดียวกัน เปลี่ยนชื่อหมวดที่เก็บไว้ก่อนนำกลับมาใช้งาน" : ineligible ? "หมวดมีประวัติหรือข้อมูลอ้างอิง จึงลบถาวรไม่ได้ อ่านข้อมูลล่าสุดเพื่อตรวจสถานะ" : presented.message, requestId: presented.requestId, rename: !editor && duplicate } });
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!intent || !isEditor || recovery || !management.getCurrent()) return;
    const captured = intent;
    const attempt = claim(); if (!attempt) return;
    try {
      await form.handleSubmit(async (values) => {
        if (!active(attempt)) return;
        try {
          if (captured.kind === "create") await create({ ...values, type: captured.type });
          else if (captured.kind === "edit") await update(captured.base, values);
          await committed(attempt);
        } catch (error) { rejected(error, attempt, true); }
      }, (errors) => {
        if (!active(attempt)) return;
        setFocusField((["name", "color", "icon"] as const).find((field) => errors[field]));
        dispatch({ kind: "phase", phase: { kind: "ready" } });
      })(event);
    } finally { release(attempt); }
  }
  async function confirm() {
    if (!intent || isEditor || recovery || !management.getCurrent()) return;
    const captured = intent;
    const attempt = claim(); if (!attempt) return;
    try {
      if (captured.kind === "archive") await archive(captured.base);
      else if (captured.kind === "unarchive") await unarchive(captured.base);
      else await remove(captured.base);
      await committed(attempt);
    } catch (error) { rejected(error, attempt, false); }
    finally { release(attempt); }
  }
  async function refresh() {
    if (command.current || refreshing || sessionEnded) return;
    const attempt = { operation: ++operation.current, session: getBrowserSessionRevision() };
    command.current = attempt; setRefreshing(true);
    const captured = recovery;
    if (captured) dispatch({ kind: "phase", phase: { ...captured, read: "pending" } });
    try {
      if (captured && lifecycle) { try { await lifecycle.confirmedChange(); } catch {} }
      const snapshot = await management.reload();
      if (!active(attempt) || !snapshot || management.getCurrent() !== snapshot) return;
      if (captured) dispatch({ kind: "phase", phase: { ...captured, read: "observed" } });
      setNotice(captured ? "อ่านข้อมูลล่าสุดแล้ว ข้อมูลนี้ไม่พิสูจน์ผลคำขอก่อนหน้า ค่าที่กรอกยังอยู่และยังไม่ได้ส่งคำขอซ้ำ" : "อ่านรายการล่าสุดแล้ว");
    } catch (error) {
      if (!active(attempt)) return;
      if (captured) dispatch({ kind: "phase", phase: { ...captured, read: "failed" }, failure: presentAPIError(error) });
      else setNotice("อ่านรายการไม่ได้ กรุณาลองอ่านอีกครั้ง");
    } finally { if (active(attempt)) setRefreshing(false); release(attempt); }
  }
  function adopt(keepDraft: boolean) {
    if (!observed || !intent || command.current || refreshing) return;
    if (intent.kind === "create") { dispatch({ kind: "select", intent }); setNotice("เลือกเริ่มคำขอสร้างใหม่แล้ว โปรดตรวจรายการและชื่อก่อนกดเพิ่มหมวดอีกครั้ง"); return; }
    if (!latest) { operation.current++; dispatch({ kind: "close" }); restoreFocus.current = true; setNotice("รับทราบว่าไม่พบหมวดในข้อมูลล่าสุด ผลนี้ไม่พิสูจน์ว่าคำขอก่อนหน้าลบสำเร็จ"); return; }
    if (intent.kind === "edit" && !keepDraft) { setDiscard({ kind: "adopt", base: latest }); return; }
    dispatch({ kind: "select", intent: { ...intent, base: latest } }); setNotice("เลือกใช้เวอร์ชันล่าสุดแล้ว ยังไม่ได้ส่งคำขอ กรุณาตรวจและยืนยันอีกครั้ง");
  }
  return {
    view: { categories: current?.categories ?? [], readState: sessionEnded ? "loading" as const : management.state.kind, selection,
      locked: locked || !current, notice: !open ? notice : undefined, heading,
      onSelection: (next: Selection) => { if (!locked && !open) setSelection(next); },
      onRefresh: () => void refresh(), onCreate: (source: HTMLButtonElement) => select({ kind: "create", type: selection.type }, source),
      onEdit: (category: ManagedCategory, source: HTMLButtonElement) => select({ kind: "edit", base: category }, source),
      onAction: (kind: "archive" | "unarchive" | "delete", category: ManagedCategory, source: HTMLButtonElement) => { if (!category.systemDefault) select({ kind, base: category }, source); } },
    dialog: { open, intent, pending: locked, blocked: Boolean(recovery), failure: workspace.kind === "open" ? workspace.failure : undefined,
      notice: open ? notice : undefined, recovery, observed: Boolean(observed), latest,
      errors: form.formState.errors, nameBinding: { ...nameBinding, ref: (element: HTMLInputElement | null) => { nameBinding.ref(element); nameInput.current = element; } },
      colorBinding, iconBinding, initialFocus: nameInput, finalFocus,
      onClose: close, onSubmit: submit, onConfirm: () => void confirm(), onRefresh: () => void refresh(), onAdopt: adopt,
      onRename: () => { if (base && !locked) select({ kind: "edit", base }); } },
    discard: { open: Boolean(discard), onCancel: () => setDiscard(undefined), onDiscard: () => {
      if (!discard || command.current) return;
      operation.current++;
      if (discard.kind === "adopt") { form.reset(metadata(discard.base)); dispatch({ kind: "select", intent: { kind: "edit", base: discard.base } }); setFocusField("name"); }
      else { form.reset(blank()); dispatch({ kind: "close" }); restoreFocus.current = true; }
      setDiscard(undefined);
    } },
  };
}

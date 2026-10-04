"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useController, useForm } from "react-hook-form";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AccountSummaryResponse, CreateAccountRequest, UpdateAccountRequest } from "@/lib/api/generated/ledger";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { AccountDraftConfirmation, AccountFormDialog, type AccountFailure } from "./account-form-dialog";
import { formatLocalDate, formatMinorBaht, minorToBahtInput } from "./adapters";
import { createAccount, readBrowserAccounts, updateAccount } from "@/features/accounts/api/browser";
import { accountFormSchema, type AccountFormInput, type AccountFormValues } from "./schema";

const typeNames: Record<string, string> = { cash: "เงินสด", bank: "ธนาคาร", e_wallet: "กระเป๋าเงิน" };
const serverFields = [
  ["name", "name"], ["type", "type"], ["openingBalanceMinor", "openingBalance"], ["trackingStartDate", "trackingStartDate"],
] as const;
const fieldMessages: Record<string, Record<string, string>> = {
  name: { invalid: "ชื่อบัญชีต้องมี 1–80 ตัวอักษร", duplicate: "ชื่อบัญชีนี้ถูกใช้แล้ว" },
  type: { invalid: "กรุณาเลือกประเภทบัญชี" },
  openingBalanceMinor: { invalid: "ยอดตั้งต้นไม่ถูกต้อง", locked: "แก้ยอดตั้งต้นไม่ได้หลังบัญชีมีธุรกรรม" },
  trackingStartDate: { invalid: "วันที่เริ่มติดตามไม่ถูกต้อง", locked: "แก้วันที่เริ่มติดตามไม่ได้หลังบัญชีมีธุรกรรม" },
};



function blankValues(today: string): AccountFormInput {
  return { name: "", type: "" as AccountFormInput["type"], openingBalance: "0.00", trackingStartDate: today };
}

function accountValues(account: AccountSummaryResponse): AccountFormInput {
  return {
    name: account.name,
    type: account.type as AccountFormInput["type"],
    openingBalance: minorToBahtInput(account.openingBalanceMinor),
    trackingStartDate: account.trackingStartDate,
  };
}

export function AccountsPageContent({
  initialAccounts,
  today,
  create = createAccount,
  update = updateAccount,
  read = readBrowserAccounts,
}: {
  initialAccounts: AccountSummaryResponse[];
  today: string;
  create?: (values: CreateAccountRequest) => Promise<AccountSummaryResponse>;
  update?: (id: string, values: UpdateAccountRequest) => Promise<AccountSummaryResponse>;
  read?: () => Promise<AccountSummaryResponse[]>;
}) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [editing, setEditing] = useState<AccountSummaryResponse>();
  const [open, setOpen] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [nextSelection, setNextSelection] = useState<{ account?: AccountSummaryResponse; trigger: HTMLButtonElement }>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const mutationInFlight = useRef(false);
  const [conflict, setConflict] = useState<AccountSummaryResponse>();
  const [failure, setFailure] = useState<AccountFailure>();
  const [notice, setNotice] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{ field: keyof AccountFormInput }>();
  const { register, control, handleSubmit, reset, setError, setFocus, formState: { errors, isSubmitting, isDirty } } =
    useForm<AccountFormInput, unknown, AccountFormValues>({ resolver: zodResolver(accountFormSchema), defaultValues: blankValues(today), shouldFocusError: false });
  const { field: { ref: typeInputRef, ...typeField } } = useController({ control, name: "type" });
  const { field: dateField } = useController({ control, name: "trackingStartDate" });
  const nameInputRef = useRef<HTMLInputElement>(null);
  const nameRegistration = register("name");
  const selectionLocked = isSubmitting || refreshing;

  useEffect(() => {
    if (open && !isSubmitting && focusTarget) setFocus(focusTarget.field);
  }, [open, isSubmitting, focusTarget, setFocus]);

  function selectAccount(account?: AccountSummaryResponse) {
    if (selectionLocked) return;
    if (account && conflict?.id === account.id) {
      setAccounts((current) => current.map((item) => item.id === account.id ? account : item));
    }
    setHasDraft(true);
    setEditing(account);
    setConflict(undefined);
    setFailure(undefined);
    setNotice(undefined);
    setFocusTarget(undefined);
    reset(account ? accountValues(account) : blankValues(today));
    setFocusTarget({ field: "name" });
  }


  function requestAccount(account: AccountSummaryResponse | undefined, trigger: HTMLButtonElement) {
    if (selectionLocked || mutationInFlight.current) return;
    if (hasDraft && editing?.id === account?.id) {
      triggerRef.current = trigger;
      setOpen(true);
      return;
    }
    // A lost save response must be checked before any new mutation intent.
    if (failure?.uncertain) { triggerRef.current = trigger; setOpen(true); return; }
    if (hasDraft && isDirty) { setNextSelection({ account, trigger }); return; }
    triggerRef.current = trigger;
    selectAccount(account);
    setOpen(true);
  }

  async function refreshAccounts() {
    if (selectionLocked || mutationInFlight.current) return;
    setRefreshing(true);
    setFailure(undefined);
    try {
      const current = await read();
      setAccounts(current);
      if (editing) {
        const latest = current.find((account) => account.id === editing.id);
        setConflict(latest && latest.version !== editing.version ? latest : undefined);
      }
      setNotice("รายการบัญชีเป็นข้อมูลล่าสุดแล้ว ตรวจสอบก่อนส่งอีกครั้ง");
    } catch (error) {
      const presented = presentAPIError(error);
      setFailure({ message: presented.message, requestId: presented.requestId, uncertain: true });
    } finally {
      setRefreshing(false);
    }
  }

  async function onSubmit(values: AccountFormValues) {
    if (mutationInFlight.current || refreshing || failure?.uncertain || conflict) return;
    mutationInFlight.current = true;
    setFocusTarget(undefined);
    setFailure(undefined);
    setConflict(undefined);
    setNotice(undefined);
    try {
      const saved = editing
        ? await update(editing.id, { ...values, version: editing.version })
        : await create(values);
      setAccounts((current) => editing
        ? current.map((account) => account.id === saved.id ? saved : account)
        : [...current, saved]);
      setOpen(false);
      setHasDraft(false);
      setEditing(undefined);
      reset(blankValues(today));
      setNotice(editing ? "บันทึกการแก้ไขแล้ว" : "บัญชีเพิ่มแล้ว");
    } catch (error) {
      if (isAPIError(error) && error.kind === "http") {
        if (error.status === 409 && error.code === "RESOURCE_CONFLICT") {
          setConflict(error.currentAccount);
          setFailure({ message: "ข้อมูลถูกแก้จากอุปกรณ์อื่น กรุณาตรวจข้อมูลล่าสุดก่อนตัดสินใจใหม่", requestId: error.requestId });
          return;
        }
        let firstInvalid: keyof AccountFormInput | undefined;
        for (const [serverField, formField] of serverFields) {
          const code = error.fieldErrors[serverField]?.[0];
          if (!code) continue;
          firstInvalid ??= formField;
          setError(formField, { type: "server", message: fieldMessages[serverField]?.[code] ?? "ข้อมูลไม่ถูกต้อง" });
        }
        if (firstInvalid) {
          setFocusTarget({ field: firstInvalid });
          return;
        }
      }
      const presented = presentAPIError(error);
      const uncertain = isAPIError(error) && (error.kind === "network" || error.kind === "protocol");
      setFailure({
        message: uncertain ? "ยังยืนยันผลการบันทึกไม่ได้ กรุณาตรวจรายการบัญชีก่อนส่งซ้ำ" : presented.message,
        requestId: presented.requestId,
        uncertain,
      });
    } finally {
      mutationInFlight.current = false;
    }
  }

  const submitHandler = (event: FormEvent<HTMLFormElement>) => handleSubmit(onSubmit, (invalid) => {
    for (const field of ["name", "type", "openingBalance", "trackingStartDate"] as const) {
      if (invalid[field]) { setFocusTarget({ field }); return; }
    }
  })(event);

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <header>
        <h1 className="text-page-title font-semibold tracking-tight">จัดการบัญชีการเงิน</h1>
        <p className="text-sm text-muted-foreground">ดู เพิ่ม และแก้บัญชีที่ใช้งานอยู่</p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" disabled={refreshing || isSubmitting} onClick={() => void refreshAccounts()}>
          {refreshing ? "กำลังโหลด" : "ตรวจรายการล่าสุด"}
        </Button>
        <Button type="button" variant="outline" disabled={selectionLocked} onClick={(event) => requestAccount(undefined, event.currentTarget)}>เพิ่มบัญชีใหม่</Button>
      </div>
      {!open && failure && <Alert variant="destructive">
        <AlertTitle>บันทึกบัญชีไม่สำเร็จ</AlertTitle>
        <AlertDescription><p>{failure.message}</p>{failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
          {failure.uncertain && <Button type="button" variant="outline" disabled={selectionLocked} onClick={() => void refreshAccounts()}>ตรวจสถานะบัญชี</Button>}
        </AlertDescription>
      </Alert>}
      {!open && notice && <p role="status" className="text-sm">{notice}</p>}
      {accounts.length === 0 ? <p>ยังไม่มีบัญชีการเงินที่ใช้งาน</p> : (
        <section aria-labelledby="accounts-list-title">
          <h2 id="accounts-list-title" className="mb-3 text-base font-semibold">บัญชีที่ใช้งาน</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {accounts.map((account) => (
              <Card key={account.id}>
                <CardHeader>
                  <CardTitle><h3>{account.name}</h3></CardTitle>
                  <CardDescription>{typeNames[account.type]}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-1 text-sm">
                  <p>ยอดคงเหลือ: <span className="tabular-nums">{formatMinorBaht(account.balanceMinor)}</span></p>
                  <p>ยอดตั้งต้น: <span className="tabular-nums">{formatMinorBaht(account.openingBalanceMinor)}</span></p>
                  <p>วันที่เริ่มติดตาม: {formatLocalDate(account.trackingStartDate)}</p>
                  {BigInt(account.balanceMinor) < BigInt(0) && <p>ยอดติดลบ</p>}
                  <Button type="button" variant="outline" className="mt-2 max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={selectionLocked} onClick={(event) => requestAccount(account, event.currentTarget)}>แก้ไข {account.name}</Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}
      <AccountFormDialog open={open} onOpenChange={setOpen} editing={editing} conflict={conflict} failure={failure} notice={notice}
        errors={errors} isSubmitting={isSubmitting} refreshing={refreshing}
        nameBinding={{ ...nameRegistration, ref: (element) => { nameRegistration.ref(element); nameInputRef.current = element; } }}
        balanceBinding={register("openingBalance")} typeBinding={typeField} typeInputRef={typeInputRef} dateBinding={dateField}
        initialFocus={nameInputRef} finalFocus={triggerRef} onSubmit={submitHandler}
        onRefresh={() => void refreshAccounts()} onLoadConflict={() => { if (conflict) selectAccount(conflict); }} />
      <AccountDraftConfirmation open={Boolean(nextSelection)} onCancel={() => { setNextSelection(undefined); setOpen(true); }} onDiscard={() => {
        if (!nextSelection) return;
        triggerRef.current = nextSelection.trigger;
        selectAccount(nextSelection.account);
        setNextSelection(undefined);
        setOpen(true);
      }} />
    </section>
  );
}

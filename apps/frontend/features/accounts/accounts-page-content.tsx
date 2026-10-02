"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AccountSummaryResponse, CreateAccountRequest, UpdateAccountRequest } from "@/lib/api/generated/ledger";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { formatLocalDate, formatMinorBaht, minorToBahtInput } from "./adapters";
import { createAccount, readBrowserAccounts, updateAccount } from "./api";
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

type Failure = { message: string; requestId?: string; uncertain?: boolean };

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
  const usedAccount = Boolean(editing?.hasBeenUsed);
  const [conflict, setConflict] = useState<AccountSummaryResponse>();
  const [failure, setFailure] = useState<Failure>();
  const [notice, setNotice] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{ field: keyof AccountFormInput }>();
  const { register, control, handleSubmit, reset, setError, setFocus, formState: { errors, isSubmitting } } =
    useForm<AccountFormInput, unknown, AccountFormValues>({ resolver: zodResolver(accountFormSchema), defaultValues: blankValues(today), shouldFocusError: false });
  const nameInputRef = useRef<HTMLInputElement>(null);
  const nameRegistration = register("name");
  const selectionLocked = isSubmitting || refreshing;

  useEffect(() => {
    if (!isSubmitting && focusTarget) setFocus(focusTarget.field);
  }, [isSubmitting, focusTarget, setFocus]);

  function selectAccount(account?: AccountSummaryResponse) {
    if (selectionLocked) return;
    if (account && conflict?.id === account.id) {
      setAccounts((current) => current.map((item) => item.id === account.id ? account : item));
    }
    setEditing(account);
    setConflict(undefined);
    setFailure(undefined);
    setNotice(undefined);
    setFocusTarget(undefined);
    reset(account ? accountValues(account) : blankValues(today));
    nameInputRef.current?.focus();
  }

  async function refreshAccounts() {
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
    }
  }

  const submitHandler = handleSubmit(onSubmit, (invalid) => {
    for (const field of ["name", "type", "openingBalance", "trackingStartDate"] as const) {
      if (invalid[field]) { setFocusTarget({ field }); return; }
    }
  });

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
        <Button type="button" variant="outline" disabled={selectionLocked} onClick={() => selectAccount()}>เพิ่มบัญชีใหม่</Button>
      </div>
      {notice && <p role="status" className="text-sm">{notice}</p>}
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
                  <Button type="button" variant="outline" className="mt-2 max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={selectionLocked} onClick={() => selectAccount(account)}>แก้ไข {account.name}</Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}
      <Card>
        <CardHeader>
          <CardTitle><h2>{editing ? `แก้ไข ${editing.name}` : "เพิ่มบัญชีการเงิน"}</h2></CardTitle>
          <CardDescription>ยอดตั้งต้นใช้คำนวณยอดคงเหลือ แต่ไม่ถือเป็นรายรับ</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitHandler} noValidate>
            <FieldGroup>
              <Field data-invalid={Boolean(errors.name)} data-disabled={isSubmitting}>
                <FieldLabel htmlFor="accounts-name">ชื่อบัญชี</FieldLabel>
                <Input id="accounts-name" autoComplete="off" disabled={isSubmitting} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "accounts-name-error" : undefined} {...nameRegistration} ref={(element) => { nameRegistration.ref(element); nameInputRef.current = element; }} />
                <FieldError id="accounts-name-error" errors={[errors.name]} />
              </Field>
              <Controller name="type" control={control} render={({ field }) => (
                <Field data-invalid={Boolean(errors.type)} data-disabled={isSubmitting}>
                  <FieldTitle id="accounts-type-label">ประเภทบัญชี</FieldTitle>
                  <ToggleGroup disabled={isSubmitting} aria-labelledby="accounts-type-label" aria-describedby={errors.type ? "accounts-type-error" : undefined} aria-invalid={Boolean(errors.type)} value={field.value ? [field.value] : []} onValueChange={(values) => field.onChange(values[0] ?? "")} variant="outline" className="flex-wrap">
                    <ToggleGroupItem ref={field.ref} value="cash">เงินสด</ToggleGroupItem>
                    <ToggleGroupItem value="bank">ธนาคาร</ToggleGroupItem>
                    <ToggleGroupItem value="e_wallet">กระเป๋าเงิน</ToggleGroupItem>
                  </ToggleGroup>
                  <FieldError id="accounts-type-error" errors={[errors.type]} />
                </Field>
              )} />
              <Field data-invalid={Boolean(errors.openingBalance)} data-disabled={isSubmitting || usedAccount}>
                <FieldLabel htmlFor="accounts-balance">ยอดตั้งต้น (บาท)</FieldLabel>
                <Input id="accounts-balance" type="text" inputMode="decimal" disabled={isSubmitting || usedAccount} aria-invalid={Boolean(errors.openingBalance)} aria-describedby="accounts-balance-help accounts-balance-error" {...register("openingBalance")} />
                <FieldDescription id="accounts-balance-help">กรอกยอดบวก ศูนย์ หรือยอดติดลบได้; หลังมีธุรกรรมแล้วจะแก้ยอดตั้งต้นไม่ได้</FieldDescription>
                <FieldError id="accounts-balance-error" errors={[errors.openingBalance]} />
              </Field>
              <Field data-invalid={Boolean(errors.trackingStartDate)} data-disabled={isSubmitting || usedAccount}>
                <FieldLabel htmlFor="accounts-date">วันที่เริ่มติดตาม</FieldLabel>
                <Controller name="trackingStartDate" control={control} render={({ field }) => <DatePicker id="accounts-date" label="วันที่เริ่มติดตาม" disabled={isSubmitting || usedAccount} aria-invalid={Boolean(errors.trackingStartDate)} aria-describedby="accounts-date-help accounts-date-error"  {...field} />} />
                <FieldDescription id="accounts-date-help">{usedAccount ? "บัญชีนี้เคยมีธุรกรรมแล้ว จึงแก้ยอดตั้งต้นและวันที่เริ่มติดตามไม่ได้" : "หลังมีธุรกรรมแล้วจะแก้วันที่เริ่มติดตามไม่ได้"}</FieldDescription>
                <FieldError id="accounts-date-error" errors={[errors.trackingStartDate]} />
              </Field>
              {failure && (
                <Alert variant="destructive">
                  <AlertTitle>บันทึกบัญชีไม่สำเร็จ</AlertTitle>
                  <AlertDescription>
                    <p>{failure.message}</p>
                    {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
                    {(failure.uncertain || (editing && !conflict)) && <Button type="button" variant="outline" className="mt-3" onClick={() => void refreshAccounts()}>ตรวจสถานะบัญชี</Button>}
                  </AlertDescription>
                </Alert>
              )}
              {conflict && (
                <Alert>
                  <AlertTitle>ข้อมูลบัญชีล่าสุด</AlertTitle>
                  <AlertDescription>
                    <p>{conflict.name} · {typeNames[conflict.type]} · {formatMinorBaht(conflict.openingBalanceMinor)} · {formatLocalDate(conflict.trackingStartDate)}</p>
                    <Button type="button" variant="outline" className="mt-3" disabled={selectionLocked} onClick={() => selectAccount(conflict)}>โหลดข้อมูลล่าสุด</Button>
                  </AlertDescription>
                </Alert>
              )}
              <Button type="submit" disabled={isSubmitting || refreshing || failure?.uncertain || Boolean(conflict)}>
                {isSubmitting && <Spinner aria-label="กำลังบันทึก" />}
                {editing ? "บันทึกการแก้ไข" : "เพิ่มบัญชี"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}

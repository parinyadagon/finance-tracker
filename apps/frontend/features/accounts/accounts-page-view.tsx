"use client";

import Link from "next/link";
import { cn } from "cn";
import type { ReactNode, RefObject } from "react";
import type { AccountAction, ManagedAccount } from "./model";
import type { AccountFailure } from "./account-form-dialog";
import { formatLocalDate, formatMinorBaht } from "./adapters";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const typeNames: Record<string, string> = { cash: "เงินสด", bank: "ธนาคาร", e_wallet: "กระเป๋าเงิน" };

type AccountsPageViewProps = {
  accounts: readonly ManagedAccount[];
  readState?: "ready" | "loading" | "failed";
  open: boolean;
  failure?: AccountFailure;
  notice?: string;
  refreshing: boolean;
  isSubmitting: boolean;
  selectionLocked: boolean;
  onRefresh: () => void;
  onCreate: (trigger: HTMLButtonElement) => void;
  onEdit: (account: ManagedAccount, trigger: HTMLButtonElement) => void;
  onAction: (action: AccountAction, account: ManagedAccount, trigger: HTMLButtonElement) => void;
  fallbackFocus: RefObject<HTMLHeadingElement | null>;
  formDialog: ReactNode;
  lifecycleDialog: ReactNode;
  draftConfirmation: ReactNode;
};

export function AccountsPageView({ accounts, readState = "ready", open, failure, notice, refreshing, isSubmitting, selectionLocked, onRefresh, onCreate, onEdit, onAction, fallbackFocus, formDialog, lifecycleDialog, draftConfirmation }: AccountsPageViewProps) {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <header>
        <h1 ref={fallbackFocus} tabIndex={-1} className="text-page-title font-semibold tracking-tight">จัดการบัญชีการเงิน</h1>
        <p className="text-sm text-muted-foreground">จัดการบัญชีที่ใช้งานและบัญชีที่เก็บไว้</p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" disabled={refreshing || isSubmitting} onClick={onRefresh}>
          {refreshing ? "กำลังโหลด" : "ตรวจรายการล่าสุด"}
        </Button>
        <Button type="button" variant="outline" disabled={selectionLocked} onClick={(event) => onCreate(event.currentTarget)}>เพิ่มบัญชีใหม่</Button>
      </div>
      {!open && failure && <Alert variant="destructive">
        <AlertTitle>บันทึกบัญชีไม่สำเร็จ</AlertTitle>
        <AlertDescription><p>{failure.message}</p>{failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
          {failure.uncertain && <Button type="button" variant="outline" disabled={selectionLocked} onClick={onRefresh}>ตรวจสถานะบัญชี</Button>}
        </AlertDescription>
      </Alert>}
      {!open && notice && <p role="status" className="text-sm">{notice}</p>}
      {readState !== "ready" ? <p role="status">{readState === "loading" ? "กำลังโหลดบัญชีและยอดล่าสุด…" : "โหลดบัญชีและยอดล่าสุดไม่ได้ กรุณาตรวจรายการล่าสุดอีกครั้ง"}</p> : accounts.length === 0 ? <p>ยังไม่มีบัญชีการเงินที่ใช้งาน</p> : (
        <>{([false, true] as const).map((archived) => <section key={String(archived)} aria-labelledby={archived ? "archived-accounts-title" : "accounts-list-title"}>
          <h2 id={archived ? "archived-accounts-title" : "accounts-list-title"} className="mb-3 text-base font-semibold">{archived ? "บัญชีที่เก็บไว้" : "บัญชีที่ใช้งาน"}</h2>
          {!accounts.some((account) => account.archived === archived) && <p className="text-sm text-muted-foreground">ยังไม่มีบัญชีในกลุ่มนี้</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {accounts.filter((account) => account.archived === archived).map((account) => (
              <Card key={account.id}>
                <CardHeader>
                  <CardTitle><h3>{account.name}</h3></CardTitle>
                  <CardDescription>{typeNames[account.type]}</CardDescription>
                  <Badge variant="secondary">{account.archived ? "เก็บไว้" : "ใช้งาน"}</Badge>
                </CardHeader>
                <CardContent className="flex flex-col gap-1 text-sm">
                  <p>ยอดคงเหลือ: <span className="tabular-nums">{formatMinorBaht(account.balanceMinor)}</span></p>
                  <p>ยอดตั้งต้น: <span className="tabular-nums">{formatMinorBaht(account.openingBalanceMinor)}</span></p>
                  <p>วันที่เริ่มติดตาม: {formatLocalDate(account.trackingStartDate)}</p>
                  {BigInt(account.balanceMinor) < BigInt(0) && <p>ยอดติดลบ</p>}
                  {account.hasBeenUsed && <p>มีประวัติหรือข้อมูลอ้างอิง จึงลบถาวรไม่ได้</p>}
                  {!account.archived && accounts.filter((item) => !item.archived).length === 1 && <p>บัญชีที่ใช้งานสุดท้าย ต้องมีบัญชีที่ใช้งานอย่างน้อยหนึ่งบัญชี</p>}
                  {!account.archived && <Link className={cn(buttonVariants({ variant: "outline" }), "mt-2 max-w-full whitespace-normal [overflow-wrap:anywhere]")} href={`/reconciliation?accountId=${account.id}`}>ปรับยอดบัญชีให้ตรงกับเงินจริง</Link>}
                  <Button type="button" variant="outline" className="mt-2 max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={selectionLocked} onClick={(event) => onEdit(account, event.currentTarget)}>แก้ไข {account.name}</Button>
                  <Button type="button" variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={selectionLocked} onClick={(event) => onAction(account.archived ? "unarchive" : "archive", account, event.currentTarget)}>{account.archived ? "นำกลับมาใช้งาน" : "เก็บบัญชี"} {account.name}</Button>
                  <Button type="button" variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={selectionLocked} onClick={(event) => onAction("delete", account, event.currentTarget)}>ลบถาวร {account.name}</Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>)}</>
      )}
      {formDialog}
      {lifecycleDialog}
      {draftConfirmation}
    </section>
  );
}

"use client";

import Link from "next/link";
import { cn } from "cn";
import type { ReactNode } from "react";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import type { AccountFailure } from "./account-form-dialog";
import { formatLocalDate, formatMinorBaht } from "./adapters";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const typeNames: Record<string, string> = { cash: "เงินสด", bank: "ธนาคาร", e_wallet: "กระเป๋าเงิน" };

type AccountsPageViewProps = {
  accounts: AccountSummaryResponse[];
  readState?: "ready" | "loading" | "failed";
  open: boolean;
  failure?: AccountFailure;
  notice?: string;
  refreshing: boolean;
  isSubmitting: boolean;
  selectionLocked: boolean;
  onRefresh: () => void;
  onCreate: (trigger: HTMLButtonElement) => void;
  onEdit: (account: AccountSummaryResponse, trigger: HTMLButtonElement) => void;
  formDialog: ReactNode;
  draftConfirmation: ReactNode;
};

export function AccountsPageView({ accounts, readState = "ready", open, failure, notice, refreshing, isSubmitting, selectionLocked, onRefresh, onCreate, onEdit, formDialog, draftConfirmation }: AccountsPageViewProps) {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <header>
        <h1 className="text-page-title font-semibold tracking-tight">จัดการบัญชีการเงิน</h1>
        <p className="text-sm text-muted-foreground">ดู เพิ่ม และแก้บัญชีที่ใช้งานอยู่</p>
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
                  <Link className={cn(buttonVariants({ variant: "outline" }), "mt-2 max-w-full whitespace-normal [overflow-wrap:anywhere]")} href={`/reconciliation?accountId=${account.id}`}>ปรับยอดบัญชีให้ตรงกับเงินจริง</Link>
                  <Button type="button" variant="outline" className="mt-2 max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={selectionLocked} onClick={(event) => onEdit(account, event.currentTarget)}>แก้ไข {account.name}</Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}
      {formDialog}
      {draftConfirmation}
    </section>
  );
}

import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { CircleAlertIcon, WalletCardsIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const accountTypeNames: Record<string, string> = {
  cash: "เงินสด",
  bank: "บัญชีธนาคาร",
  e_wallet: "กระเป๋าเงินอิเล็กทรอนิกส์",
};

export function formatBaht(minor: bigint): string {
  const negative = minor < BigInt(0);
  const magnitude = negative ? -minor : minor;
  const whole = new Intl.NumberFormat("th-TH", { numberingSystem: "latn" }).format(magnitude / BigInt(100));
  return `${negative ? "−" : ""}฿${whole}.${(magnitude % BigInt(100)).toString().padStart(2, "0")}`;
}

export function currentBangkokMonth(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit" }).format(now);
}

function monthLabel(month: string) {
  return new Intl.DateTimeFormat("th-TH", { calendar: "gregory", numberingSystem: "latn", timeZone: "Asia/Bangkok", year: "numeric", month: "long" }).format(new Date(`${month}-01T12:00:00+07:00`));
}

export function Dashboard({ accounts, month }: { accounts: AccountSummaryResponse[]; month: string }) {
  const total = accounts.reduce((sum, account) => sum + BigInt(account.balanceMinor), BigInt(0));
  const hasNegative = accounts.some((account) => BigInt(account.balanceMinor) < BigInt(0));

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-[18px] md:gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl leading-snug font-semibold md:text-[26px]">ภาพรวมเดือน{monthLabel(month)}</h1>
        <p className="text-muted-foreground">ยอดคงเหลือปัจจุบันจากบัญชีการเงินที่ใช้งาน</p>
      </header>
      <Card variant="hero">
        <CardHeader>
          <CardTitle>ยอดเงินรวม</CardTitle>
          <CardDescription>รวมยอดคงเหลือของบัญชีที่ใช้งาน</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-[36px] leading-tight font-medium break-all tabular-nums md:text-[44px]" aria-label={`ยอดเงินรวม ${formatBaht(total)}`}>
            {formatBaht(total)}
          </p>
        </CardContent>
      </Card>
      {hasNegative && (
        <Alert>
          <CircleAlertIcon aria-hidden="true" />
          <AlertTitle>มียอดติดลบ</AlertTitle>
          <AlertDescription>ยอดติดลบสามารถบันทึกได้ กรุณาตรวจสอบยอดบัญชีด้านล่าง</AlertDescription>
        </Alert>
      )}
      <section aria-labelledby="active-accounts-title">
        <Card>
          <CardHeader>
            <CardTitle><h2 id="active-accounts-title">บัญชีที่ใช้งาน</h2></CardTitle>
            <CardDescription>ยอดคงเหลือปัจจุบันแยกตามบัญชี</CardDescription>
          </CardHeader>
          <CardContent>
            <ul aria-labelledby="active-accounts-title" className="flex flex-col divide-y divide-border">
              {accounts.map((account) => (
                <li key={account.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 flex-1 basis-[140px] items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-field bg-muted text-action-foreground">
                      <WalletCardsIcon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium [overflow-wrap:anywhere]">{account.name}</p>
                      <p className="text-xs text-muted-foreground">{accountTypeNames[account.type] ?? account.type}</p>
                    </div>
                  </div>
                  <div className="ml-auto max-w-full text-right">
                    <p className="text-[15px] font-medium break-all tabular-nums">{formatBaht(BigInt(account.balanceMinor))}</p>
                    {BigInt(account.balanceMinor) < BigInt(0) && (
                      <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                        <CircleAlertIcon className="size-3.5" aria-hidden="true" />ยอดติดลบ
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

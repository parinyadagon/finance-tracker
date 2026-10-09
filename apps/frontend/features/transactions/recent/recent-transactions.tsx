import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import type { AccountSummaryResponse, TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { formatTransactionInstant, formatTransactionMoney } from "./presentation";

const typeLabels: Record<string, string> = { income: "รายรับ", expense: "รายจ่าย", transfer: "โอนเงิน", adjustment: "ปรับยอด" };

type AccountBalancesProps = { accounts: AccountSummaryResponse[] };

export function AccountBalances({ accounts }: AccountBalancesProps) {
  return <section aria-labelledby="income-balances-title" className="flex flex-col gap-3">
    <h2 id="income-balances-title" className="text-base font-semibold">ยอดคงเหลือปัจจุบัน</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      {accounts.map((account) => <Card key={account.id}>
        <CardHeader><CardTitle className="break-words"><h3>{account.name}</h3></CardTitle><CardDescription>บัญชีที่ใช้งาน</CardDescription></CardHeader>
        <CardContent><p className="tabular-nums">{formatTransactionMoney(account.balanceMinor)}</p>
          {BigInt(account.balanceMinor) < BigInt(0) && <p className="text-xs text-muted-foreground">คำเตือน: ยอดติดลบ ยังสามารถบันทึกรายการได้</p>}
        </CardContent>
      </Card>)}
    </div>
  </section>;
}

type RecentTransactionsProps = { transactions: TransactionSummaryResponse[] };

export function RecentTransactions({ transactions }: RecentTransactionsProps) {
  return <section aria-labelledby="recent-transactions-title" className="flex flex-col gap-3">
    <h2 id="recent-transactions-title" className="text-base font-semibold">รายการล่าสุด</h2>
    <p className="text-xs text-muted-foreground">แสดงรายการล่าสุดไม่เกิน 20 รายการ</p>
    {transactions.length === 0 ? <Empty><EmptyHeader><EmptyTitle>ยังไม่มีรายการ</EmptyTitle><EmptyDescription>บันทึกรายการแรกเพื่อเริ่มติดตามธุรกรรม</EmptyDescription></EmptyHeader></Empty> :
      <ul className="flex flex-col gap-3">
        {transactions.map((transaction) => <li key={transaction.id}>
          <Card>
            <CardHeader><CardTitle className="break-words"><h3>{typeLabels[transaction.type]} · {transaction.categoryName ?? "ไม่มีหมวดหมู่"}</h3></CardTitle>
              <CardDescription><time dateTime={transaction.occurredAt}>{formatTransactionInstant(transaction.occurredAt)}</time> (Asia/Bangkok)</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <p className="tabular-nums">{transaction.type === "income" || (transaction.type === "adjustment" && BigInt(transaction.amountMinor) > BigInt(0)) ? "+" : transaction.type === "expense" ? "−" : ""}{formatTransactionMoney(transaction.amountMinor)}</p>
              <p className="break-words">{[transaction.sourceAccountName, transaction.destinationAccountName].filter(Boolean).join(" → ")}</p>
              {transaction.note && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{transaction.note}</p>}
            </CardContent>
          </Card>
        </li>)}
      </ul>}
  </section>;
}

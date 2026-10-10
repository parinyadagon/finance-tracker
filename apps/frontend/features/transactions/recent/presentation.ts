import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";

type TransactionAmountInput = Pick<TransactionSummaryResponse, "type" | "amountMinor" | "sourceAccountId" | "destinationAccountId">;

export function formatTransactionAmount(transaction: TransactionAmountInput): string {
  const negative = transaction.type === "expense" || (transaction.type === "adjustment" && transaction.sourceAccountId !== null);
  const positive = transaction.type === "income" || (transaction.type === "adjustment" && transaction.destinationAccountId !== null);
  return `${negative ? "−" : positive ? "+" : ""}${formatTransactionMoney(transaction.amountMinor)}`;
}

export function formatTransactionMoney(minor: string): string {
  const amount = BigInt(minor);
  const magnitude = amount < BigInt(0) ? -amount : amount;
  const whole = new Intl.NumberFormat("th-TH", { numberingSystem: "latn" }).format(magnitude / BigInt(100));
  return `${amount < BigInt(0) ? "−" : ""}฿${whole}.${(magnitude % BigInt(100)).toString().padStart(2, "0")}`;
}

export function formatTransactionInstant(value: string): string {
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok", calendar: "gregory", numberingSystem: "latn",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(value));
}

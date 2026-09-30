import type { CreateIncomeRequest, CreateExpenseRequest } from "@/lib/api/generated/ledger";
import { requestBrowserJSON } from "@/lib/api/browser";
import { isAccountList } from "@/lib/api/account";
import { isIncomeResponse, isIncomeCategoryList, isRecentTransactionList } from "./contract";

type Transport = { requestJSON: typeof requestBrowserJSON };
const defaultTransport: Transport = { requestJSON: requestBrowserJSON };

export function createIncome(payload: CreateIncomeRequest, idempotencyKey: string, transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/transactions/income", { method: "POST", session: "required", body: payload, idempotencyKey, validate: isIncomeResponse });
}

export function createExpense(payload: CreateExpenseRequest, idempotencyKey: string, transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/transactions/expense", { method: "POST", session: "required", body: payload, idempotencyKey, validate: isIncomeResponse });
}

export function readIncomeCategories(transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/categories/income", { method: "GET", session: "required", validate: isIncomeCategoryList });
}
export function readRecentTransactions(transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/transactions/recent", { method: "GET", session: "required", validate: isRecentTransactionList });
}
export function readIncomeAccounts(transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/accounts", { method: "GET", session: "required", validate: isAccountList });
}

export async function readIncomeViews() {
  const [accounts, categories, recent] = await Promise.all([readIncomeAccounts(), readIncomeCategories(), readRecentTransactions()]);
  return { accounts, categories, recent };
}
export type IncomeViews = Awaited<ReturnType<typeof readIncomeViews>>;

export function readExpenseCategories(transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/categories/expense", { method: "GET", session: "required", validate: isIncomeCategoryList });
}
export async function readExpenseViews() {
  const [accounts, categories, recent] = await Promise.all([readIncomeAccounts(), readExpenseCategories(), readRecentTransactions()]);
  return { accounts, categories, recent };
}
export type ExpenseViews = Awaited<ReturnType<typeof readExpenseViews>>;

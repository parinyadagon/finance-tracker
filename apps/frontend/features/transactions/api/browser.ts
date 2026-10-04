import type { AccountSummaryResponse, IncomeCategoryResponse, ExpenseCategoryResponse, TransactionSummaryResponse, TransactionFormPreferencesResponse, CreateIncomeRequest, CreateExpenseRequest } from "@/lib/api/generated/ledger";
import { requestBrowserJSON } from "@/lib/api/browser";
import { isAccountList } from "@/lib/api/account";
import { isFormPreferences, isIncomeResponse, isIncomeCategoryList, isRecentTransactionList, isTransactionPage, isTransactionFilterOptions } from "./contract";

type Transport = { requestJSON: typeof requestBrowserJSON };
const defaultTransport: Transport = { requestJSON: requestBrowserJSON };

export function readTransactionPage(query: string, signal?: AbortSignal, transport: Transport = defaultTransport) {
  return transport.requestJSON(`/api/transactions${query ? `?${query}` : ""}`, { method: "GET", session: "required", signal, validate: isTransactionPage });
}
export function readTransactionFilterOptions(signal?: AbortSignal, transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/transactions/filter-options", { method: "GET", session: "required", signal, validate: isTransactionFilterOptions });
}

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

export async function readIncomeViews(): Promise<IncomeViews> {
  const [accounts, categories, recent, preferences] = await Promise.all([readIncomeAccounts(), readIncomeCategories(), readRecentTransactions(), readFormPreferences("income")]);
  return { accounts, categories, recent, preferences };
}
export type IncomeViews = { accounts: AccountSummaryResponse[]; categories: IncomeCategoryResponse[]; recent: TransactionSummaryResponse[]; preferences?: TransactionFormPreferencesResponse };

export function readExpenseCategories(transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/categories/expense", { method: "GET", session: "required", validate: isIncomeCategoryList });
}
export async function readExpenseViews(): Promise<ExpenseViews> {
  const [accounts, categories, recent, preferences] = await Promise.all([readIncomeAccounts(), readExpenseCategories(), readRecentTransactions(), readFormPreferences("expense")]);
  return { accounts, categories, recent, preferences };
}
export type ExpenseViews = { accounts: AccountSummaryResponse[]; categories: ExpenseCategoryResponse[]; recent: TransactionSummaryResponse[]; preferences?: TransactionFormPreferencesResponse };

export function readFormPreferences(type: "income" | "expense", transport: Transport = defaultTransport) {
  return transport.requestJSON(`/api/transactions/form-preferences?type=${type}`, { method: "GET", session: "required", validate: isFormPreferences });
}

import type { AccountSummaryResponse, IncomeCategoryResponse, ExpenseCategoryResponse, TransactionSummaryResponse, TransactionFormPreferencesResponse, CreateIncomeRequest, CreateExpenseRequest, CreateTransferRequest } from "@/lib/api/generated/ledger";
import { requestBrowserJSON } from "@/lib/api/browser";
import type { UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { APIError, isAPIError } from "@/lib/api/error";
import { isTransactionDetail, isTransactionID } from "@/lib/api/transaction";
import type { TransactionEditSnapshot } from "@/features/transactions/edit/edit-schema";
import { isAccountList } from "@/lib/api/account";
import { isTransferResponse, isFormPreferences, isIncomeResponse, isExpenseResponse, isIncomeCategoryList, isExpenseCategoryList, isRecentTransactionList, isTransactionPage, isTransactionFilterOptions } from "./contract";

type Transport = { requestJSON: typeof requestBrowserJSON };
const defaultTransport: Transport = { requestJSON: requestBrowserJSON };

export async function readTransactionDetail(id: string, signal?: AbortSignal, transport: Transport = defaultTransport) {
  if (!isTransactionID(id)) throw APIError.http(404, "NOT_FOUND");
  const result = await transport.requestJSON(`/api/transactions/${id}`, { method: "GET", session: "required", signal, validate: isTransactionDetail });
  if (result.id.toLowerCase() !== id.toLowerCase()) throw APIError.protocol(200);
  return result;
}
export async function readTransactionEditViews(id: string, signal?: AbortSignal, transport: Transport = defaultTransport): Promise<TransactionEditSnapshot> {
  const transaction = await readTransactionDetail(id, signal, transport);
  if (!["income", "expense", "transfer"].includes(transaction.type)) return { transaction, accounts: [], options: { accounts: [], categories: [] } };
  const [accounts, options] = await Promise.all([
    transport.requestJSON("/api/accounts", { method: "GET", session: "required", signal, validate: isAccountList }),
    readTransactionFilterOptions(signal, transport),
  ]);
  return { transaction, accounts, options };
}
export async function updateTransaction(id: string, payload: UpdateTransactionRequest, signal?: AbortSignal, transport: Transport = defaultTransport) {
  if (!isTransactionID(id)) throw APIError.http(404, "NOT_FOUND");
  try {
    const result = await transport.requestJSON(`/api/transactions/${id}`, { method: "PATCH", session: "required", signal, body: payload, validate: isTransactionDetail });
    if (result.id.toLowerCase() !== id.toLowerCase() || result.version !== payload.version + 1) throw APIError.protocol(200);
    return result;
  } catch (error) {
    if (isAPIError(error) && error.kind === "http" && error.currentTransaction && error.currentTransaction.id.toLowerCase() !== id.toLowerCase()) throw APIError.protocol(409);
    throw error;
  }
}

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
  return transport.requestJSON("/api/transactions/expense", { method: "POST", session: "required", body: payload, idempotencyKey, validate: isExpenseResponse });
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
  return transport.requestJSON("/api/categories/expense", { method: "GET", session: "required", validate: isExpenseCategoryList });
}
export async function readExpenseViews(): Promise<ExpenseViews> {
  const [accounts, categories, recent, preferences] = await Promise.all([readIncomeAccounts(), readExpenseCategories(), readRecentTransactions(), readFormPreferences("expense")]);
  return { accounts, categories, recent, preferences };
}
export type ExpenseViews = { accounts: AccountSummaryResponse[]; categories: ExpenseCategoryResponse[]; recent: TransactionSummaryResponse[]; preferences?: TransactionFormPreferencesResponse };

export function readFormPreferences(type: "income" | "expense" | "transfer", transport: Transport = defaultTransport) {
  return transport.requestJSON(`/api/transactions/form-preferences?type=${type}`, { method: "GET", session: "required", validate: isFormPreferences });
}

export function createTransfer(payload: CreateTransferRequest, idempotencyKey: string, transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/transactions/transfer", { method: "POST", session: "required", body: payload, idempotencyKey, validate: isTransferResponse });
}
export type TransferViews = { accounts: AccountSummaryResponse[]; categories: []; recent: TransactionSummaryResponse[]; preferences?: TransactionFormPreferencesResponse };
export async function readTransferViews(): Promise<TransferViews> {
  const [accounts, recent, preferences] = await Promise.all([readIncomeAccounts(), readRecentTransactions(), readFormPreferences("transfer")]);
  return { accounts, categories: [], recent, preferences };
}

import "server-only";
import { isAccountList } from "@/lib/api/account";
import { APIError } from "@/lib/api/error";
import { isTransactionDetail, isTransactionID } from "@/lib/api/transaction";
import type { TransferViews } from "./browser";
import type { TransactionEditSnapshot } from "@/features/transactions/edit/edit-schema";
import { requestServerJSON, type ServerTransport } from "@/lib/api/server";
import { isFormPreferences, isIncomeCategoryList, isExpenseCategoryList, isRecentTransactionList, isTransactionPage, isTransactionFilterOptions } from "./contract";

type Transport = Pick<ServerTransport, "requestJSON">;
const defaultTransport: Transport = { requestJSON: requestServerJSON };

export async function readTransactionEditViews(id: string, transport: Transport = defaultTransport): Promise<TransactionEditSnapshot> {
  if (!isTransactionID(id)) throw APIError.http(404, "NOT_FOUND");
  const transaction = await transport.requestJSON(`/api/transactions/${id}`, { validate: isTransactionDetail });
  if (transaction.id.toLowerCase() !== id.toLowerCase()) throw APIError.protocol(200);
  if (!["income", "expense", "transfer"].includes(transaction.type)) return { transaction, accounts: [], options: { accounts: [], categories: [] } };
  const [accounts, options] = await Promise.all([
    transport.requestJSON("/api/accounts", { validate: isAccountList }), readTransactionFilterOptions(transport),
  ]);
  return { transaction, accounts, options };
}

export function readTransactionPage(query: string, transport: Transport = defaultTransport) {
  return transport.requestJSON(`/api/transactions${query ? `?${query}` : ""}`, { validate: isTransactionPage });
}
export function readTransactionFilterOptions(transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/transactions/filter-options", { validate: isTransactionFilterOptions });
}

export function readRecentTransactions(transport: Transport = defaultTransport) {
  return transport.requestJSON("/api/transactions/recent", { validate: isRecentTransactionList });
}
export async function readIncomeViews(transport: Transport = defaultTransport) {
  const [accounts, categories, recent, preferences] = await Promise.all([
    transport.requestJSON("/api/accounts", { validate: isAccountList }),
    transport.requestJSON("/api/categories/income", { validate: isIncomeCategoryList }),
    readRecentTransactions(transport),
    transport.requestJSON("/api/transactions/form-preferences?type=income", { validate: isFormPreferences }),
  ]);
  return { accounts, categories, recent, preferences };
}

export async function readExpenseViews(transport: Transport = defaultTransport) {
  const [accounts, categories, recent, preferences] = await Promise.all([
    transport.requestJSON("/api/accounts", { validate: isAccountList }),
    transport.requestJSON("/api/categories/expense", { validate: isExpenseCategoryList }),
    readRecentTransactions(transport),
    transport.requestJSON("/api/transactions/form-preferences?type=expense", { validate: isFormPreferences }),
  ]);
  return { accounts, categories, recent, preferences };
}

export async function readTransferViews(transport: Transport = defaultTransport): Promise<TransferViews> {
  const [accounts, recent, preferences] = await Promise.all([
    transport.requestJSON("/api/accounts", { validate: isAccountList }), readRecentTransactions(transport),
    transport.requestJSON("/api/transactions/form-preferences?type=transfer", { validate: isFormPreferences }),
  ]);
  return { accounts, categories: [], recent, preferences };
}

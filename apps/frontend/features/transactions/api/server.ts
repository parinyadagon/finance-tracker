import "server-only";
import { isAccountList } from "@/lib/api/account";
import { requestServerJSON, type ServerTransport } from "@/lib/api/server";
import { isFormPreferences, isIncomeCategoryList, isRecentTransactionList, isTransactionPage, isTransactionFilterOptions } from "./contract";

type Transport = Pick<ServerTransport, "requestJSON">;
const defaultTransport: Transport = { requestJSON: requestServerJSON };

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
    transport.requestJSON("/api/categories/expense", { validate: isIncomeCategoryList }),
    readRecentTransactions(transport),
    transport.requestJSON("/api/transactions/form-preferences?type=expense", { validate: isFormPreferences }),
  ]);
  return { accounts, categories, recent, preferences };
}

import type { IncomeCategoryResponse, ExpenseCategoryResponse, TransactionSummaryResponse, TransactionFormPreferencesResponse, TransactionPageResponse, TransactionFilterOptionsResponse } from "@/lib/api/generated/ledger";
import validateIncome from "@/lib/api/generated/validators/income-response.mjs";
import validateExpense from "@/lib/api/generated/validators/expense-response.mjs";
import validateIncomeCategory from "@/lib/api/generated/validators/income-category.mjs";
import validateExpenseCategory from "@/lib/api/generated/validators/expense-category.mjs";
import validateSummary from "@/lib/api/generated/validators/transaction-summary.mjs";
import validatePage from "@/lib/api/generated/validators/transaction-page.mjs";
import validateFilterOptions from "@/lib/api/generated/validators/transaction-filter-options.mjs";
import validatePreferences from "@/lib/api/generated/validators/transaction-form-preferences.mjs";

import validateTransfer from "@/lib/api/generated/validators/transfer-response.mjs";

export const isTransferResponse = validateTransfer;
export const isIncomeResponse = validateIncome;
export const isExpenseResponse = validateExpense;

export function isIncomeCategoryList(value: unknown): value is IncomeCategoryResponse[] {
  return Array.isArray(value) && value.every(validateIncomeCategory);
}

export function isExpenseCategoryList(value: unknown): value is ExpenseCategoryResponse[] {
  return Array.isArray(value) && value.every(validateExpenseCategory);
}

export function isRecentTransactionList(value: unknown): value is TransactionSummaryResponse[] {
  return Array.isArray(value) && value.length <= 20 && value.every(validateSummary);
}

export function isTransactionPage(value: unknown): value is TransactionPageResponse {
  if (!validatePage(value)) return false;
  const total = BigInt(value.total);
  const offset = BigInt(value.page - 1) * BigInt(value.pageSize);
  const remaining = total > offset ? total - offset : BigInt(0);
  const expected = remaining > BigInt(value.pageSize) ? value.pageSize : Number(remaining);
  if (value.items.length !== expected) return false;
  if (value.hasNextPage !== (offset + BigInt(value.items.length) < total)) return false;
  return new Set(value.items.map((item) => item.id)).size === value.items.length;
}

export function isTransactionFilterOptions(value: unknown): value is TransactionFilterOptionsResponse {
  return validateFilterOptions(value) && [value.accounts, value.categories].every((group) =>
    new Set(group.map((item) => item.id)).size === group.length);
}

export function isFormPreferences(value: unknown): value is TransactionFormPreferencesResponse {
  return validatePreferences(value) && new Set(value.categoryIds).size === value.categoryIds.length;
}

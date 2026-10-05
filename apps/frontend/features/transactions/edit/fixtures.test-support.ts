import { account, category, transaction } from "@/features/transactions/model/fixtures.test-support";
import type { TransactionEditSnapshot } from "./edit-schema";

export const expenseCategory = { id: "44444444-4444-4444-8444-444444444444", name: "อาหาร", type: "expense", archived: false };
export const detail = { ...transaction, sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false };
export const snapshot: TransactionEditSnapshot = { transaction: detail, accounts: [account], options: {
  accounts: [{ id: account.id, name: account.name, type: account.type, archived: false }],
  categories: [{ id: category.id, name: category.name, type: "income", archived: false }, expenseCategory],
} };

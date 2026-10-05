import { expect, it } from "vitest";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";
import { editFormSchema, editValues, type TransactionEditSnapshot } from "./edit-schema";

const original = { ...transaction, destinationAccountArchived: true, sourceAccountArchived: false, categoryArchived: true };
const snapshot: TransactionEditSnapshot = { transaction: original, accounts: [], options: {
  accounts: [{ id: account.id, name: account.name, type: "cash", archived: true }],
  categories: [{ id: category.id, name: category.name, type: "income", archived: true }],
} };

it("retains old archived references and converts every editable field into an exact PATCH", () => {
  const schema = editFormSchema(snapshot, () => new Date(now));
  const draft = { ...editValues(original), amount: "999,999,999,999.99", note: "  Cafe\u0301  " };
  expect(schema.parse(draft)).toEqual({ type: "income", destinationAccountId: account.id, categoryId: category.id,
    amountMinor: "99999999999999", note: "Café", occurredAt: transaction.occurredAt });
});

import { expect, it } from "vitest";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";
import { editFormSchema, editValues, type TransactionEditSnapshot } from "./edit-schema";
import { snapshot as active, expenseCategory } from "./fixtures.test-support";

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

it.each([
  { amount: "0" }, { amount: "-1" }, { amount: "1000000000000" }, { amount: "1.001" },
  { occurredAt: "2026-02-30T10:00:00" }, { occurredAt: "2026-09-29T10:05:01" },
  { categoryId: expenseCategory.id }, { destinationAccountId: "foreign" }, { categoryId: "foreign" },
  { note: "a".repeat(501) }, { note: "a\0b" },
])("rejects invalid editable fields without producing a command: %j", (change) => {
  expect(editFormSchema(active, () => new Date(now)).safeParse({ ...editValues(active.transaction), ...change }).success).toBe(false);
});
it("rejects a newly chosen archived reference and an instant before tracking start", () => {
  const other = "55555555-5555-4555-8555-555555555555";
  const refs = { ...active, options: { accounts: [...active.options.accounts, { ...active.options.accounts[0], id: other, archived: true }], categories: [...active.options.categories, { ...active.options.categories[0], id: other, archived: true }] } };
  const schema = editFormSchema(refs, () => new Date(now));
  expect(schema.safeParse({ ...editValues(active.transaction), destinationAccountId: other }).success).toBe(false);
  expect(schema.safeParse({ ...editValues(active.transaction), categoryId: other }).success).toBe(false);
  const tracked = { ...active, accounts: [{ ...account, trackingStartDate: "2026-09-30" }] };
  expect(editFormSchema(tracked, () => new Date(now)).safeParse(editValues(active.transaction)).success).toBe(false);
});

import { expect, it } from "vitest";
import { expenseFormSchema } from "./expense-schema";
import { account, category, now } from "./fixtures.test-support";

const schema = () => expenseFormSchema([account], [category], () => new Date(now));
const draft = { sourceAccountId: account.id, categoryId: category.id, amount: "250.25", occurredAt: "2026-09-29T10:00:00", note: "  Cafe\u0301  " };

it("maps an Expense draft into exact minor units, source account, NFC note and UTC instant", () => {
  expect(schema().parse(draft)).toEqual({ sourceAccountId: account.id, categoryId: category.id, amountMinor: "25025", occurredAt: now, note: "Café" });
});

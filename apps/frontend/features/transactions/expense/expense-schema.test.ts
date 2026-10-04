import { expect, it } from "vitest";
import { expenseFormSchema } from "./expense-schema";
import { account, category, now } from "@/features/transactions/model/fixtures.test-support";

const schema = () => expenseFormSchema([account], [category], () => new Date(now));
const draft = { sourceAccountId: account.id, categoryId: category.id, amount: "250.25", occurredAt: "2026-09-29T10:00:00", note: "  Cafe\u0301  " };

it("maps an Expense draft into exact minor units, source account, NFC note and UTC instant", () => {
  expect(schema().parse(draft)).toEqual({ sourceAccountId: account.id, categoryId: category.id, amountMinor: "25025", occurredAt: now, note: "Café" });
});

it("rejects invalid Expense money, inactive references, dates and notes on the correct field", () => {
  for (const [field, value] of [
    ["amount", "0"], ["amount", "-1"], ["amount", "1.001"], ["amount", "1e3"], ["amount", "1000000000000"],
    ["sourceAccountId", "missing"], ["categoryId", "missing"],
    ["occurredAt", "2026-09-23T23:59:59"], ["occurredAt", "2026-09-29T10:05:01"], ["occurredAt", "2026-02-30T10:00"],
    ["note", "🙂".repeat(501)], ["note", "bad\0note"],
  ]) {
    const result = schema().safeParse({ ...draft, [field]: value });
    expect(result.success, field).toBe(false);
    if (!result.success) expect(result.error.issues[0].path).toEqual([field]);
  }
});

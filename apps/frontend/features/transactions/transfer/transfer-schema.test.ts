import { expect, it } from "vitest";
import { account, now } from "@/features/transactions/model/fixtures.test-support";
import { transferFormSchema } from "./transfer-schema";

const destination = { ...account, id: "55555555-5555-4555-8555-555555555555", trackingStartDate: "2026-09-29" };
const draft = { sourceAccountId: account.id, destinationAccountId: destination.id, amount: "100.25", occurredAt: "2026-09-29T10:00:00", note: "  Cafe\u0301  " };
it("creates an exact two-role command without category and allows a negative source", () => {
  expect(transferFormSchema([account, destination], () => new Date(now)).parse(draft)).toEqual({ sourceAccountId: account.id, destinationAccountId: destination.id, amountMinor: "10025", occurredAt: now, note: "Café" });
});
it.each([
  { sourceAccountId: destination.id }, { sourceAccountId: "foreign" }, { destinationAccountId: "foreign" },
  { amount: "0" }, { amount: "1.001" }, { amount: "1000000000000" },
  { occurredAt: "" }, { occurredAt: "invalid" }, { occurredAt: "2026-02-30T10:00:00" },
  { occurredAt: "2026-09-28T10:00:00" }, { occurredAt: "2026-09-29T10:05:01" },
  { note: "a\0b" }, { note: "a".repeat(501) },
])("rejects invalid Transfer draft %j", (change) => {
  expect(transferFormSchema([account, destination], () => new Date(now)).safeParse({ ...draft, ...change }).success).toBe(false);
});

it("checks the later tracking boundary independently when it is the source", () => {
  const parsed = transferFormSchema([account, destination], () => new Date(now)).safeParse({ ...draft, sourceAccountId: destination.id, destinationAccountId: account.id, occurredAt: "2026-09-28T10:00:00" });
  expect(parsed.success).toBe(false);
  if (!parsed.success) expect(parsed.error.issues.some(issue => issue.path[0] === "occurredAt")).toBe(true);
});

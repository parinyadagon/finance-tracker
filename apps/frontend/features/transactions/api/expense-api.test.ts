import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";
import { createExpense, readExpenseCategories, readFormPreferences } from "./browser";
import { account, category, now, transaction } from "@/features/transactions/model/fixtures.test-support";

it("sends the Expense source account and original intent key through CSRF transport", async () => {
  const payload = { sourceAccountId: account.id, categoryId: category.id, amountMinor: "25025", occurredAt: now };
  let sent: unknown;
  let key: string | null = null;
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.post("http://localhost/api/transactions/expense", async ({ request }) => {
      sent = await request.json(); key = request.headers.get("Idempotency-Key");
      return HttpResponse.json({ id: transaction.id, version: 1 }, { status: 201 });
    }),
  );
  const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
  await expect(createExpense(payload, "expense-intent-123456", transport)).resolves.toEqual({ id: transaction.id, version: 1 });
  expect(sent).toEqual(payload);
  expect(key).toBe("expense-intent-123456");
});

it("rejects malformed Expense results and preferences while preserving safe field errors", async () => {
  const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
  const payload = { sourceAccountId: account.id, categoryId: category.id, amountMinor: "25025", occurredAt: now };
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.post("http://localhost/api/transactions/expense", () => HttpResponse.json({ id: transaction.id, version: 0 }, { status: 201 })),
    http.get("http://localhost/api/categories/expense", () => HttpResponse.json([{ ...category, name: null }])),
    http.get("http://localhost/api/transactions/form-preferences", () => HttpResponse.json({ lastAccountId: 1, categoryIds: [] })),
  );
  await expect(createExpense(payload, "expense-intent-123456", transport)).rejects.toMatchObject({ kind: "protocol", status: 201 });
  await expect(readExpenseCategories(transport)).rejects.toMatchObject({ kind: "protocol" });
  await expect(readFormPreferences("expense", transport)).rejects.toMatchObject({ kind: "protocol" });
  server.use(http.post("http://localhost/api/transactions/expense", () => HttpResponse.json({ code: "VALIDATION_ERROR", message: "private detail", fieldErrors: { sourceAccountId: ["invalid"] }, requestId: "safe-expense" }, { status: 422, headers: { "X-Request-ID": "safe-expense" } })));
  await expect(createExpense(payload, "expense-intent-123456", transport)).rejects.toMatchObject({ kind: "http", status: 422, fieldErrors: { sourceAccountId: ["invalid"] } });
});

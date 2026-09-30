import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";
import { createExpense } from "./api";
import { account, category, now, transaction } from "./fixtures.test-support";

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

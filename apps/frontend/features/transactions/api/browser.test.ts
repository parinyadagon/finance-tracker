import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";
import { createIncome, readIncomeCategories, readRecentTransactions, readIncomeAccounts } from "./browser";
import { account, category, payload, transaction } from "@/features/transactions/model/fixtures.test-support";

describe("Income transport", () => {
  it("uses generated Income contract with the intent key and validates the committed result", async () => {
    let sent: unknown;
    let key: string | null = null;
    server.use(
      http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
      http.post("http://localhost/api/transactions/income", async ({ request }) => {
        sent = await request.json(); key = request.headers.get("Idempotency-Key");
        return HttpResponse.json({ id: transaction.id, version: 1 }, { status: 201 });
      }),
    );
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
    await expect(createIncome(payload, "income-intent-123456", transport)).resolves.toEqual({ id: transaction.id, version: 1 });
    expect(sent).toEqual(payload);
    expect(key).toBe("income-intent-123456");
  });
  it("reads only the supplied owner-scoped API views and accepts nullable recent fields", async () => {
    server.use(
      http.get("http://localhost/api/categories/income", () => HttpResponse.json([category])),
      http.get("http://localhost/api/transactions/recent", () => HttpResponse.json([transaction])),
      http.get("http://localhost/api/accounts", () => HttpResponse.json([account])),
    );
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
    await expect(readIncomeCategories(transport)).resolves.toEqual([category]);
    await expect(readRecentTransactions(transport)).resolves.toEqual([transaction]);
    await expect(readIncomeAccounts(transport)).resolves.toEqual([account]);
  });
  it("rejects malformed success/read data and retains safe validation and conflict errors", async () => {
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
    server.use(
      http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
      http.post("http://localhost/api/transactions/income", () => HttpResponse.json({ id: transaction.id, version: 0 }, { status: 201 })),
      http.get("http://localhost/api/categories/income", () => HttpResponse.json([{ ...category, name: null }])),
      http.get("http://localhost/api/transactions/recent", () => HttpResponse.json([{ ...transaction, amountMinor: 125075 }])),
    );
    await expect(createIncome(payload, "income-intent-123456", transport)).rejects.toMatchObject({ kind: "protocol", status: 201 });
    await expect(readIncomeCategories(transport)).rejects.toMatchObject({ kind: "protocol" });
    await expect(readRecentTransactions(transport)).rejects.toMatchObject({ kind: "protocol" });
    for (const [status, code, fieldErrors] of [[422, "VALIDATION_ERROR", { amountMinor: ["invalid"] }], [409, "IDEMPOTENCY_CONFLICT", {}]] as const) {
      server.use(http.post("http://localhost/api/transactions/income", () => HttpResponse.json(
        { code, message: "raw private detail", fieldErrors, requestId: "safe-income" }, { status, headers: { "X-Request-ID": "safe-income" } },
      )));
      await expect(createIncome(payload, "income-intent-123456", transport)).rejects.toMatchObject({ kind: "http", status, code, fieldErrors, requestId: "safe-income" });
    }
  });
});

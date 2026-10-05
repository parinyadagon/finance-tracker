import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";
import { transaction } from "@/features/transactions/model/fixtures.test-support";
import { readTransactionDetail, updateTransaction } from "./browser";

const detail = { ...transaction, sourceAccountArchived: false, destinationAccountArchived: true, categoryArchived: true };

it("reads detail and PATCHes exact money without a creation key, retaining a safe latest conflict", async () => {
  const payload = { type: "income", destinationAccountId: transaction.destinationAccountId!, categoryId: transaction.categoryId!, amountMinor: "99999999999999", occurredAt: transaction.occurredAt, version: 1 };
  let writes = 0;
  server.use(
    http.get(`http://localhost/api/transactions/${transaction.id}`, () => HttpResponse.json(detail)),
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.patch(`http://localhost/api/transactions/${transaction.id}`, async ({ request }) => {
      writes++;
      expect(request.headers.get("Idempotency-Key")).toBeNull();
      expect(request.headers.get("X-CSRF-Token")).toBe("a".repeat(43));
      expect(await request.json()).toEqual(payload);
      return HttpResponse.json({ code: "RESOURCE_CONFLICT", message: "SECRET", fieldErrors: {}, requestId: "edit-conflict", currentVersion: 2,
        currentTransaction: { ...detail, version: 2, note: "ข้อมูลล่าสุด", privateOwner: "SECRET" } }, { status: 409, headers: { "X-Request-ID": "edit-conflict" } });
    }),
  );
  const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
  await expect(readTransactionDetail(transaction.id, undefined, transport)).resolves.toEqual(detail);
  try { await updateTransaction(transaction.id, payload, undefined, transport); throw new Error("expected conflict"); }
  catch (error) {
    expect(error).toMatchObject({ kind: "http", status: 409, currentTransaction: { ...detail, version: 2, note: "ข้อมูลล่าสุด" } });
    expect(JSON.stringify(error)).not.toContain("SECRET");
  }
  expect(writes).toBe(1);
});

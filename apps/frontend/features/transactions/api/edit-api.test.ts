import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";
import { transaction } from "@/features/transactions/model/fixtures.test-support";
import { readTransactionDetail, updateTransaction } from "./browser";
import { readTransactionEditViews } from "./server";
import { isTransactionDetail } from "@/lib/api/transaction";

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

it.each([{ version: 0 }, { amountMinor: 125075 }, { categoryId: null }, { categoryArchived: undefined }, { occurredAt: "invalid" }])("rejects a malformed detail contract: %j", (change) => {
  expect(isTransactionDetail({ ...detail, ...change })).toBe(false);
});
it("rejects invalid/foreign detail IDs before showing or loading reference data", async () => {
  const requestJSON = vi.fn().mockResolvedValue({ ...detail, id: "55555555-5555-4555-8555-555555555555" });
  await expect(readTransactionDetail("bad/id", undefined, { requestJSON })).rejects.toMatchObject({ status: 404 });
  expect(requestJSON).not.toHaveBeenCalled();
  await expect(readTransactionEditViews(detail.id, { requestJSON })).rejects.toMatchObject({ kind: "protocol" });
  expect(requestJSON).toHaveBeenCalledOnce();
});
it("does not accept a successful PATCH with a wrong ID or version", async () => {
  const payload = { type: "income", destinationAccountId: transaction.destinationAccountId!, categoryId: transaction.categoryId!, amountMinor: "100", occurredAt: transaction.occurredAt, version: 1 };
  const requestJSON = vi.fn().mockResolvedValue(detail);
  await expect(updateTransaction(detail.id, payload, undefined, { requestJSON })).rejects.toMatchObject({ kind: "protocol" });
  requestJSON.mockResolvedValue({ ...detail, version: 2, id: "55555555-5555-4555-8555-555555555555" });
  await expect(updateTransaction(detail.id, payload, undefined, { requestJSON })).rejects.toMatchObject({ kind: "protocol" });
});
it("passes server validators for detail and reference reads and preserves old archived labels", async () => {
  const requestJSON = vi.fn().mockResolvedValueOnce(detail).mockResolvedValueOnce([]).mockResolvedValueOnce({ accounts: [], categories: [] });
  await expect(readTransactionEditViews(detail.id, { requestJSON })).resolves.toEqual({ transaction: detail, accounts: [], options: { accounts: [], categories: [] } });
  expect(requestJSON.mock.calls.map(([path]) => path)).toEqual([`/api/transactions/${detail.id}`, "/api/accounts", "/api/transactions/filter-options"]);
  expect(requestJSON.mock.calls[0][1].validate).toBe(isTransactionDetail);
});

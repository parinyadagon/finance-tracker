import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { createServerTransport } from "@/lib/api/server";
import { server } from "@/test/mocks/server";
import { account, now, transaction } from "@/features/transactions/model/fixtures.test-support";
import { isTransactionDetail } from "@/lib/api/transaction";
import { readAPIError } from "@/lib/api/error";
import { createTransfer, readTransactionEditViews, readTransactionDetail, updateTransaction } from "./browser";
import { readTransactionEditViews as readServerEdit, readTransferViews } from "./server";

const destinationId = "55555555-5555-4555-8555-555555555555";
const payload = { sourceAccountId: account.id, destinationAccountId: destinationId, amountMinor: "10000", occurredAt: now };
const detail = { ...transaction, ...payload, type: "transfer", sourceAccountName: account.name, destinationAccountName: "ธนาคาร", categoryId: null, categoryName: null, sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false };

it("sends an exact Transfer payload with CSRF and an unchanged explicit creation key", async () => {
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.post("http://localhost/api/transactions/transfer", async ({ request }) => {
      expect(request.headers.get("Idempotency-Key")).toBe("frozen-transfer-key");
      expect(request.headers.get("X-CSRF-Token")).toBe("a".repeat(43));
      expect(await request.json()).toEqual(payload);
      return HttpResponse.json({ id: transaction.id, version: 1 }, { status: 201 });
    }),
  );
  const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
  await expect(createTransfer(payload, "frozen-transfer-key", transport)).resolves.toEqual({ id: transaction.id, version: 1 });
});

it.each([{ id: "bad", version: 1 }, { id: transaction.id, version: 0 }, { id: transaction.id, version: 2147483648 }])("rejects malformed generated Transfer creation identity %j", async (body) => {
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.post("http://localhost/api/transactions/transfer", () => HttpResponse.json(body, { status: 201 })),
  );
  await expect(createTransfer(payload, "frozen-transfer-key", createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() }))).rejects.toMatchObject({ kind: "protocol" });
});

it("reads Transfer initial accounts, recent and source-only preference without category requests", async () => {
  const requestJSON = vi.fn().mockImplementation(async (path: string) => path === "/api/accounts" ? [account] : path.includes("preferences") ? { lastAccountId: account.id, categoryIds: [] } : [detail]);
  await expect(readTransferViews({ requestJSON })).resolves.toEqual({ accounts: [account], categories: [], recent: [detail], preferences: { lastAccountId: account.id, categoryIds: [] } });
  expect(requestJSON.mock.calls.map(([path]) => path)).toEqual(["/api/accounts", "/api/transactions/recent", "/api/transactions/form-preferences?type=transfer"]);
});

it.each(["browser", "server"])("loads both-role Transfer edit references in %s reader", async (kind) => {
  const requestJSON = vi.fn().mockResolvedValueOnce(detail).mockResolvedValueOnce([account]).mockResolvedValueOnce({ accounts: [], categories: [] });
  await expect(kind === "browser" ? readTransactionEditViews(detail.id, undefined, { requestJSON }) : readServerEdit(detail.id, { requestJSON })).resolves.toMatchObject({ transaction: detail, accounts: [account] });
  expect(requestJSON).toHaveBeenCalledTimes(3);
});

it("rejects same-account Transfer detail at the shared boundary without mutating the response", async () => {
  expect(isTransactionDetail(detail)).toBe(true);
  const malformed = { ...detail, destinationAccountId: account.id.toUpperCase() };
  const before = JSON.stringify(malformed);
  expect(isTransactionDetail(malformed)).toBe(false);
  expect(JSON.stringify(malformed)).toBe(before);
  server.use(http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })), http.get(`http://localhost/api/transactions/${detail.id}`, () => HttpResponse.json(malformed)),
    http.patch(`http://localhost/api/transactions/${detail.id}`, () => HttpResponse.json({ ...malformed, version: 2 })));
  const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
  await expect(readTransactionDetail(detail.id, undefined, transport)).rejects.toMatchObject({ kind: "protocol" });
  const serverTransport = createServerTransport({ fetch: globalThis.fetch, internalURL: "http://localhost", readCookies: async () => ({ get: () => ({ value: "fixture-session" }) }) });
  await expect(readServerEdit(detail.id, serverTransport)).rejects.toMatchObject({ kind: "protocol" });
  await expect(updateTransaction(detail.id, { ...payload, type: "transfer", version: 1 }, undefined, transport)).rejects.toMatchObject({ kind: "protocol" });
  const conflict = await readAPIError(new Response(JSON.stringify({ code: "RESOURCE_CONFLICT", message: "safe", fieldErrors: {}, requestId: "transfer-conflict", currentVersion: malformed.version, currentTransaction: malformed }), { status: 409, headers: { "Content-Type": "application/json", "X-Request-ID": "transfer-conflict" } }));
  expect(conflict).toMatchObject({ kind: "http", status: 409 });
  expect(conflict).not.toHaveProperty("currentTransaction", expect.anything());
});

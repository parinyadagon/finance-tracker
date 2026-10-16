import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { createServerTransport } from "@/lib/api/server";
import { readAPIError } from "@/lib/api/error";
import { readTransactionDetail, updateTransaction } from "@/features/transactions/api/browser";
import { readTransactionEditViews } from "@/features/transactions/api/server";
import { undoTransaction } from "@/features/transactions/api/lifecycle";
import type { UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { detail } from "@/features/transactions/edit/fixtures.test-support";
import { server } from "@/test/mocks/server";

const command = {
  type: "income", destinationAccountId: "22222222-2222-4222-8222-222222222222",
  categoryId: "33333333-3333-4333-8333-333333333333", amountMinor: "100",
  occurredAt: detail.occurredAt, version: 1,
} satisfies UpdateTransactionRequest;

function browserTransport() { return createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() }); }
function serverTransport() {
  return createServerTransport({ fetch: globalThis.fetch, internalURL: "http://localhost", readCookies: async () => ({ get: () => undefined }) });
}

const operations = [
  { name: "browser GET", method: "GET", path: `/api/transactions/${detail.id}`, run: () => readTransactionDetail(detail.id, undefined, browserTransport()) },
  { name: "browser PATCH", method: "PATCH", path: `/api/transactions/${detail.id}`, run: () => updateTransaction(detail.id, command, undefined, browserTransport()) },
  { name: "browser Undo", method: "POST", path: "/api/transactions/undo", run: () => undoTransaction("A".repeat(43), undefined, browserTransport()) },
  { name: "server GET", method: "GET", path: `/api/transactions/${detail.id}`, run: async () => (await readTransactionEditViews(detail.id, serverTransport())).transaction },
];

const invalidDetails = [
  { name: "Income source", change: { sourceAccountId: detail.destinationAccountId } },
  { name: "Income destination", change: { destinationAccountId: null } },
  { name: "Income category", change: { categoryId: null } },
  { name: "Expense destination", change: { type: "expense", sourceAccountId: detail.destinationAccountId } },
  { name: "Expense source", change: { type: "expense", destinationAccountId: null } },
  { name: "Expense category", change: { type: "expense", sourceAccountId: detail.destinationAccountId, destinationAccountId: null, categoryId: null } },
  { name: "array enum", change: { type: ["income"] } },
  { name: "numeric amount", change: { amountMinor: 100 } },
  { name: "overflow version", change: { version: 2147483648 } },
  { name: "missing nullable field", change: { note: undefined } },
];

describe.each(operations)("generated Detail at $name", (operation) => {
  function respond(payload: unknown) {
    let calls = 0;
    server.use(
      http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
      http.get("http://localhost/api/accounts", () => HttpResponse.json([])),
      http.get("http://localhost/api/transactions/filter-options", () => HttpResponse.json({ accounts: [], categories: [] })),
      http.all(`http://localhost${operation.path}`, ({ request }) => {
        expect(request.method).toBe(operation.method);
        calls++;
        return new HttpResponse(JSON.stringify(payload), { headers: { "Content-Type": "application/json" } });
      }),
    );
    return () => calls;
  }
  it("preserves valid exact strings and unknown success fields without a retry", async () => {
    const payload = { ...detail, version: 2, amountMinor: "00000000000100", extra: { untouched: true } };
    const calls = respond(payload);
    await expect(operation.run()).resolves.toEqual(payload);
    expect(calls()).toBe(1);
  });
  it.each(invalidDetails)("classifies $name as protocol success-body failure without retry", async ({ change }) => {
    const calls = respond({ ...detail, version: 2, ...change });
    await expect(operation.run()).rejects.toMatchObject({ kind: "protocol", status: 200 });
    expect(calls()).toBe(1);
  });
});

it.each(["browser", "server"])("checks the requested ID in the real %s GET transport", async (host) => {
  let reads = 0;
  server.use(http.get(`http://localhost/api/transactions/${detail.id}`, () => {
    reads++;
    return HttpResponse.json({ ...detail, id: "ffffffff-ffff-ffff-ffff-ffffffffffff" });
  }));
  const read = host === "browser" ? readTransactionDetail(detail.id, undefined, browserTransport()) : readTransactionEditViews(detail.id, serverTransport());
  await expect(read).rejects.toMatchObject({ kind: "protocol", status: 200 });
  expect(reads).toBe(1);
});

it.each([{ version: 1 }, { version: 3 }, { version: 2, id: "ffffffff-ffff-ffff-ffff-ffffffffffff" }])("checks PATCH operation identity and version after generated admission: %j", async (change) => {
  let writes = 0;
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.patch(`http://localhost/api/transactions/${detail.id}`, () => { writes++; return HttpResponse.json({ ...detail, ...change }); }),
  );
  await expect(updateTransaction(detail.id, command, undefined, browserTransport())).rejects.toMatchObject({ kind: "protocol", status: 200 });
  expect(writes).toBe(1);
});

it("accepts case-insensitive requested UUIDs in both real GET transports and PATCH", async () => {
  const id = "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA";
  const payload = { ...detail, id: id.toLowerCase(), version: 2 };
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.all(`http://localhost/api/transactions/${id}`, () => HttpResponse.json(payload)),
    http.get("http://localhost/api/accounts", () => HttpResponse.json([])),
    http.get("http://localhost/api/transactions/filter-options", () => HttpResponse.json({ accounts: [], categories: [] })),
  );
  await expect(readTransactionDetail(id, undefined, browserTransport())).resolves.toEqual(payload);
  await expect(readTransactionEditViews(id, serverTransport())).resolves.toMatchObject({ transaction: payload });
  await expect(updateTransaction(id, command, undefined, browserTransport())).resolves.toEqual(payload);
});

it.each([
  { name: "matching snapshot", status: 409, code: "RESOURCE_CONFLICT", currentVersion: 2, change: {}, keep: true },
  { name: "inconsistent version", status: 409, code: "RESOURCE_CONFLICT", currentVersion: 3, change: {}, keep: false },
  { name: "invalid cross-field", status: 409, code: "RESOURCE_CONFLICT", currentVersion: 2, change: { sourceAccountId: detail.destinationAccountId }, keep: false },
  { name: "wrong HTTP status", status: 422, code: "RESOURCE_CONFLICT", currentVersion: 2, change: {}, keep: false },
  { name: "wrong error code", status: 409, code: "IDEMPOTENCY_CONFLICT", currentVersion: 2, change: {}, keep: false },
])("retains envelope classification and safe projection for $name", async ({ status, code, currentVersion, change, keep }) => {
  const snapshot = { ...detail, version: 2, ...change, privateOwner: "SECRET" };
  const error = await readAPIError(new Response(JSON.stringify({ code, message: "SECRET", fieldErrors: {}, requestId: "detail-boundary", currentVersion, currentTransaction: snapshot }), {
    status, headers: { "Content-Type": "application/json", "X-Request-ID": "detail-boundary" },
  }));
  expect(error).toMatchObject({ kind: "http", status, code, requestId: "detail-boundary" });
  if (error.kind !== "http") throw new Error("valid HTTP envelope lost");
  expect(error.currentTransaction).toEqual(keep ? { ...detail, version: 2 } : undefined);
  expect(JSON.stringify(error)).not.toContain("SECRET");
  expect(snapshot.privateOwner).toBe("SECRET");
});

it("keeps a foreign PATCH conflict as protocol 409 without unsafe automatic retry", async () => {
  let writes = 0;
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.patch(`http://localhost/api/transactions/${detail.id}`, () => {
      writes++;
      return HttpResponse.json({ code: "RESOURCE_CONFLICT", message: "SECRET", fieldErrors: {}, requestId: "foreign", currentVersion: 2,
        currentTransaction: { ...detail, id: "ffffffff-ffff-ffff-ffff-ffffffffffff", version: 2 } }, { status: 409, headers: { "X-Request-ID": "foreign" } });
    }),
  );
  await expect(updateTransaction(detail.id, command, undefined, browserTransport())).rejects.toMatchObject({ kind: "protocol", status: 409 });
  expect(writes).toBe(1);
});

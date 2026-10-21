import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { isTransactionFilterOptions, isTransactionPage, isRecentTransactionList } from "@/features/transactions/api/contract";
import { createAccount, readBrowserAccounts } from "@/features/accounts/api/browser";
import { readAccounts } from "@/features/accounts/api/server";
import * as browserTransactions from "@/features/transactions/api/browser";
import * as serverTransactions from "@/features/transactions/api/server";
import { server } from "@/test/mocks/server";
import { isAccountList, isAccountSummary } from "@/lib/api/account";
import { createBrowserTransport } from "@/lib/api/browser";
import { readAPIError } from "@/lib/api/error";
import type { AccountSummaryResponse, TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { createServerTransport } from "@/lib/api/server";
import { isTransactionDetail } from "@/lib/api/transaction";

const account: AccountSummaryResponse = {
  id: "10000000-0000-0000-0000-000000000001",
  name: "Cash",
  type: "cash",
  openingBalanceMinor: "0",
  balanceMinor: "100",
  trackingStartDate: "2026-10-10",
  version: 1,
  hasBeenUsed: true,
};

const detail: TransactionDetailResponse = {
  id: "30000000-0000-0000-0000-000000000001",
  type: "income",
  amountMinor: "100",
  sourceAccountId: null,
  sourceAccountName: null,
  destinationAccountId: account.id,
  destinationAccountName: account.name,
  categoryId: "20000000-0000-0000-0000-000000000001",
  categoryName: "Salary",
  note: null,
  occurredAt: "2026-10-10T12:00:00Z",
  version: 1,
  sourceAccountArchived: false,
  destinationAccountArchived: false,
  categoryArchived: false,
};

describe("runtime DTO enum admission", () => {
  it("rejects an account type array instead of trusting its string conversion", () => {
    expect(isAccountSummary({ ...account, type: ["cash"] })).toBe(false);
  });

  it("rejects a transaction detail type array", () => {
    expect(isTransactionDetail({ ...detail, type: ["income"] })).toBe(false);
  });

  it("rejects a recent summary type array", () => {
    expect(isRecentTransactionList([{ ...detail, type: ["income"] }])).toBe(false);
  });

  it("rejects a paged summary type array", () => {
    expect(isTransactionPage({ items: [{ ...detail, type: ["income"] }], total: "1", page: 1, pageSize: 20, hasNextPage: false })).toBe(false);
  });

  it("rejects an account filter type array", () => {
    expect(isTransactionFilterOptions({ accounts: [{ id: account.id, name: account.name, type: ["cash"], archived: false }], categories: [] })).toBe(false);
  });

  it("rejects a category filter type array", () => {
    expect(isTransactionFilterOptions({ accounts: [], categories: [{ id: detail.categoryId, name: detail.categoryName, type: ["income"], archived: false }] })).toBe(false);
  });
});

type EnumGate = {
  name: string;
  validTypes: string[];
  payload: (type: unknown) => unknown;
  validate: (value: unknown) => boolean;
};

function transactionPayload(type: unknown) {
  if (type === "transfer") {
    return { ...detail, type, sourceAccountId: "10000000-0000-0000-0000-000000000002", sourceAccountName: "Bank", categoryId: null, categoryName: null };
  }
  return type === "expense"
    ? { ...detail, type, sourceAccountId: account.id, sourceAccountName: account.name, destinationAccountId: null, destinationAccountName: null }
    : { ...detail, type };
}

function pagePayload(type: unknown) {
  return { items: [transactionPayload(type)], total: "1", page: 1, pageSize: 20, hasNextPage: false };
}

function accountOptions(type: unknown) {
  return { accounts: [{ id: account.id, name: account.name, type, archived: true }], categories: [] };
}

function categoryOptions(type: unknown) {
  return { accounts: [], categories: [{ id: detail.categoryId, name: detail.categoryName, type, archived: true }] };
}

const accountTypes = ["cash", "bank", "e_wallet"];
const transactionTypes = ["income", "expense", "transfer", "adjustment"];
const categoryTypes = ["income", "expense"];
const enumGates: EnumGate[] = [
  { name: "account", validTypes: accountTypes, payload: (type) => ({ ...account, type }), validate: isAccountSummary },
  { name: "account list", validTypes: accountTypes, payload: (type) => [{ ...account, type }], validate: isAccountList },
  { name: "detail", validTypes: transactionTypes, payload: transactionPayload, validate: isTransactionDetail },
  { name: "recent", validTypes: transactionTypes, payload: (type) => [transactionPayload(type)], validate: isRecentTransactionList },
  { name: "page", validTypes: transactionTypes, payload: pagePayload, validate: isTransactionPage },
  { name: "account filter", validTypes: accountTypes, payload: accountOptions, validate: isTransactionFilterOptions },
  { name: "category filter", validTypes: categoryTypes, payload: categoryOptions, validate: isTransactionFilterOptions },
];

describe("runtime DTO enum values", () => {
  it.each(enumGates)("admits every original string enum at the $name gate", ({ validTypes, payload, validate }) => {
    for (const type of validTypes) expect(validate(payload(type)), type).toBe(true);
  });

  it.each(enumGates)("rejects non-string, unknown and missing types at the $name gate", ({ validTypes, payload, validate }) => {
    const allowedType = validTypes[0];
    const invalidTypes: unknown[] = [
      [allowedType], [], [allowedType, allowedType], {}, null, 1, true, false,
      "unknown", "", undefined, new String(allowedType), { toString: allowedType },
    ];
    for (const type of invalidTypes) expect(validate(payload(type)), String(JSON.stringify(type))).toBe(false);
    const missingTypePayload: unknown = JSON.parse(JSON.stringify(payload(undefined)));
    expect(validate(missingTypePayload)).toBe(false);
  });

  it.each(enumGates)("never invokes object coercion at the $name gate", ({ validTypes, payload, validate }) => {
    const toString = vi.fn(() => validTypes[0]);
    const throwingToString = vi.fn(() => { throw new Error("must not coerce DTO fields"); });
    expect(validate(payload({ toString }))).toBe(false);
    expect(validate(payload({ toString: throwingToString }))).toBe(false);
    expect(toString).not.toHaveBeenCalled();
    expect(throwingToString).not.toHaveBeenCalled();
  });

  it("retains account field checks and detail reference rules for primitive enums", () => {
    expect(isAccountSummary({ ...account, hasBeenUsed: "true" })).toBe(false);
    expect(isAccountSummary({ ...account, version: "1" })).toBe(false);
    expect(isTransactionDetail({ ...detail, sourceAccountId: account.id })).toBe(false);
    expect(isTransactionDetail({ ...detail, destinationAccountId: null })).toBe(false);
    expect(isTransactionDetail({ ...detail, categoryId: null })).toBe(false);
    const expense = transactionPayload("expense");
    expect(isTransactionDetail({ ...expense, destinationAccountId: account.id })).toBe(false);
    expect(isTransactionDetail({ ...expense, sourceAccountId: null })).toBe(false);
    expect(isTransactionDetail({ ...expense, categoryId: null })).toBe(false);
    expect(isTransactionDetail({ ...detail, categoryId: "invalid-id" })).toBe(false);
    expect(isTransactionDetail({ ...detail, categoryArchived: "false" })).toBe(false);
    expect(isTransactionDetail({ ...detail, amountMinor: "0" })).toBe(false);
    expect(isTransactionDetail({ ...detail, version: 1.5 })).toBe(false);
  });

  it("retains nullable summary references, full-page scanning and filter identity checks", () => {
    const nullable = { ...detail, sourceAccountId: null, sourceAccountName: null, destinationAccountId: null, destinationAccountName: null, categoryId: null, categoryName: null, note: null };
    expect(isRecentTransactionList([{ ...nullable, type: "adjustment", amountMinor: "-100" }])).toBe(true);
    expect(isRecentTransactionList([{ ...nullable, type: "transfer" }])).toBe(true);
    expect(isTransactionPage({ items: [{ ...nullable, type: "transfer" }], total: "1", page: 1, pageSize: 20, hasNextPage: false })).toBe(true);
    expect(isRecentTransactionList([{ ...nullable, type: "transfer", categoryName: 1 }])).toBe(false);
    expect(isRecentTransactionList([{ ...detail, occurredAt: "invalid" }])).toBe(false);
    const items = Array.from({ length: 21 }, (_, index) => ({ ...detail, id: `summary-${index}` }));
    const page = { items, total: "21", page: 1, pageSize: 21, hasNextPage: false };
    expect(isTransactionPage(page)).toBe(true);
    expect(isRecentTransactionList(items)).toBe(false);
    expect(isTransactionPage({ ...page, items: [...items.slice(0, 20), { ...items[20], type: ["income"] }] })).toBe(false);
    expect(isTransactionFilterOptions({ ...accountOptions("cash"), accounts: [{ id: account.id, name: account.name, type: "cash", archived: "true" }] })).toBe(false);
    expect(isTransactionFilterOptions({ accounts: [], categories: [{ id: "category", name: "Salary", type: "cash", archived: false }] })).toBe(false);
    const option = { id: account.id, name: account.name, type: "bank", archived: true };
    expect(isTransactionFilterOptions({ accounts: [option, option], categories: [] })).toBe(false);
    expect(isTransactionFilterOptions({ accounts: [], categories: [] })).toBe(true);
  });
});

type BrowserTransport = ReturnType<typeof createBrowserTransport>;
type ServerTransport = ReturnType<typeof createServerTransport>;
type WireCase = {
  name: string;
  path: string;
  validType: string;
  payload: (type: unknown) => unknown;
  readBrowser: (transport: BrowserTransport) => Promise<unknown>;
  readServer: (transport: ServerTransport) => Promise<unknown>;
};
const backendOrigin = "http://backend.internal";
const wireCases: WireCase[] = [
  { name: "accounts", path: "/api/accounts", validType: "cash", payload: (type) => [{ ...account, type }], readBrowser: readBrowserAccounts, readServer: readAccounts },
  { name: "detail", path: `/api/transactions/${detail.id}`, validType: "income", payload: transactionPayload,
    readBrowser: (transport) => browserTransactions.readTransactionDetail(detail.id, undefined, transport),
    readServer: (transport) => serverTransactions.readTransactionEditViews(detail.id, transport).then((snapshot) => snapshot.transaction) },
  { name: "recent", path: "/api/transactions/recent", validType: "income", payload: (type) => [transactionPayload(type)], readBrowser: browserTransactions.readRecentTransactions, readServer: serverTransactions.readRecentTransactions },
  { name: "page", path: "/api/transactions", validType: "income", payload: pagePayload,
    readBrowser: (transport) => browserTransactions.readTransactionPage("", undefined, transport),
    readServer: (transport) => serverTransactions.readTransactionPage("", transport) },
  { name: "account filter", path: "/api/transactions/filter-options", validType: "cash", payload: accountOptions,
    readBrowser: (transport) => browserTransactions.readTransactionFilterOptions(undefined, transport), readServer: serverTransactions.readTransactionFilterOptions },
  { name: "category filter", path: "/api/transactions/filter-options", validType: "income", payload: categoryOptions,
    readBrowser: (transport) => browserTransactions.readTransactionFilterOptions(undefined, transport), readServer: serverTransactions.readTransactionFilterOptions },
];

function jsonResponse(payload: unknown, status = 200) {
  return new HttpResponse(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}

function browserTransport() {
  return createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
}

function serverTransport() {
  return createServerTransport({ fetch: globalThis.fetch, internalURL: backendOrigin, readCookies: async () => ({ get: () => undefined }) });
}

function serveRead(path: string, payload: unknown) {
  server.use(
    http.get("http://localhost/api/accounts", () => jsonResponse([account])),
    http.get(`${backendOrigin}/api/accounts`, () => jsonResponse([account])),
    http.get("http://localhost/api/transactions/filter-options", () => jsonResponse({ accounts: [], categories: [] })),
    http.get(`${backendOrigin}/api/transactions/filter-options`, () => jsonResponse({ accounts: [], categories: [] })),
  );
  server.use(
    http.get(`http://localhost${path}`, () => jsonResponse(payload)),
    http.get(`${backendOrigin}${path}`, () => jsonResponse(payload)),
  );
}

describe("runtime DTO guards through browser and server HTTP readers", () => {
  it.each(wireCases)("returns valid $name JSON unchanged", async ({ path, validType, payload, readBrowser, readServer }) => {
    const expected = payload(validType);
    serveRead(path, expected);
    await expect(readBrowser(browserTransport())).resolves.toEqual(expected);
    await expect(readServer(serverTransport())).resolves.toEqual(expected);
  });

  it.each(wireCases)("rejects malformed $name success JSON before consumer callbacks", async ({ path, validType, payload, readBrowser, readServer }) => {
    for (const malformedType of [[validType], { toString: validType }, 1, null, true, "unknown", undefined]) {
      serveRead(path, payload(malformedType));
      const browserConsumer = vi.fn();
      const serverConsumer = vi.fn();
      await expect(readBrowser(browserTransport()).then(browserConsumer)).rejects.toMatchObject({ kind: "protocol", status: 200 });
      await expect(readServer(serverTransport()).then(serverConsumer)).rejects.toMatchObject({ kind: "protocol", status: 200 });
      expect(browserConsumer).not.toHaveBeenCalled();
      expect(serverConsumer).not.toHaveBeenCalled();
    }
  });

  it("rejects an account summary type array on a successful create", async () => {
    server.use(
      http.get("http://localhost/api/auth/csrf", () => jsonResponse({ token: "a".repeat(43) })),
      http.post("http://localhost/api/accounts", () => jsonResponse({ ...account, type: ["cash"] }, 201)),
    );
    await expect(createAccount({ name: account.name, type: "cash", openingBalanceMinor: "0", trackingStartDate: account.trackingStartDate }, browserTransport())).rejects.toMatchObject({ kind: "protocol", status: 201 });
  });
});

function conflictPayload(accountType: unknown, transactionType: unknown) {
  return {
    code: "RESOURCE_CONFLICT", message: "raw private backend message", fieldErrors: { version: ["stale"] }, requestId: "enum-conflict",
    currentVersion: 2,
    currentAccount: { ...account, type: accountType, version: 2, secret: "private account field" },
    currentTransaction: { ...transactionPayload(transactionType), version: 2, secret: "private transaction field" },
  };
}

function conflictResponse(payload: unknown) {
  return new HttpResponse(JSON.stringify(payload), { status: 409, headers: { "Content-Type": "application/json", "X-Request-ID": "enum-conflict" } });
}

const safeConflictEnvelope = { kind: "http", status: 409, code: "RESOURCE_CONFLICT", fieldErrors: { version: ["stale"] }, requestId: "enum-conflict" };
type MalformedEnumCase = { name: string; type: (allowed: string) => unknown };
const malformedConflictTypes: MalformedEnumCase[] = [
  { name: "coercible array", type: (allowed) => [allowed] },
  { name: "object with toString property", type: (allowed) => ({ toString: allowed }) },
  { name: "null", type: () => null },
  { name: "number", type: () => 1 },
  { name: "boolean", type: () => true },
  { name: "unknown string", type: () => "unknown" },
  { name: "missing type", type: () => undefined },
];

describe("conflict snapshot enum admission", () => {
  it("omits malformed Account and Transaction snapshots after real JSON parsing", async () => {
    for (const invalid of malformedConflictTypes) {
      const error = await readAPIError(conflictResponse(conflictPayload(invalid.type("cash"), invalid.type("income"))));
      expect(error, invalid.name).toMatchObject(safeConflictEnvelope);
      expect(error).toHaveProperty("currentAccount", undefined);
      expect(error).toHaveProperty("currentTransaction", undefined);
      expect(JSON.stringify(error)).not.toMatch(/private|raw/);
    }
  });

  it("preserves every valid snapshot enum and only contract fields", async () => {
    for (const type of accountTypes) {
      const error = await readAPIError(conflictResponse(conflictPayload(type, "income")));
      expect(error).toMatchObject(safeConflictEnvelope);
      expect(error).toHaveProperty("currentAccount", { ...account, type, version: 2 });
      expect(JSON.stringify(error)).not.toMatch(/private|secret|raw/);
    }
    for (const type of transactionTypes) {
      const error = await readAPIError(conflictResponse(conflictPayload("cash", type)));
      expect(error).toHaveProperty("currentTransaction", { ...transactionPayload(type), version: 2 });
      expect(JSON.stringify(error)).not.toMatch(/private|secret|raw/);
    }
  });

  it("validates Account and Transaction snapshots independently", async () => {
    const validAccount = await readAPIError(conflictResponse(conflictPayload("cash", ["income"])));
    expect(validAccount).toMatchObject(safeConflictEnvelope);
    expect(validAccount).toHaveProperty("currentAccount", { ...account, version: 2 });
    expect(validAccount).toHaveProperty("currentTransaction", undefined);
    const validTransaction = await readAPIError(conflictResponse(conflictPayload(["cash"], "income")));
    expect(validTransaction).toMatchObject(safeConflictEnvelope);
    expect(validTransaction).toHaveProperty("currentAccount", undefined);
    expect(validTransaction).toHaveProperty("currentTransaction", { ...detail, version: 2 });
  });

  it.each([false, true])("retains safe HTTP 409 metadata through both transports when valid snapshots are %s", async (valid) => {
    const payload = conflictPayload(valid ? "cash" : ["cash"], valid ? "income" : ["income"]);
    server.use(
      http.get("http://localhost/api/accounts", () => conflictResponse(payload)),
      http.get(`${backendOrigin}/api/accounts`, () => conflictResponse(payload)),
    );
    for (const read of [() => readBrowserAccounts(browserTransport()), () => readAccounts(serverTransport())]) {
      const pending = read();
      await expect(pending).rejects.toMatchObject(safeConflictEnvelope);
      await expect(pending).rejects.toHaveProperty("currentAccount", valid ? { ...account, version: 2 } : undefined);
      await expect(pending).rejects.toHaveProperty("currentTransaction", valid ? { ...detail, version: 2 } : undefined);
    }
  });
});

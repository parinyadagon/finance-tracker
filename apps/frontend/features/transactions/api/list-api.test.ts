import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";
import { transaction } from "@/features/transactions/model/fixtures.test-support";
import { readTransactionPage, readTransactionFilterOptions } from "./browser";
import { readTransactionPage as readServerPage, readTransactionFilterOptions as readServerOptions } from "./server";
import { isTransactionPage, isTransactionFilterOptions } from "./contract";

export const page = { items: [transaction], total: "2", page: 1, pageSize: 1, hasNextPage: true };
export const options = { accounts: [{ id: "a", name: "บัญชีเดิม", type: "cash", archived: true }], categories: [{ id: "c", name: "หมวดเดิม", type: "income", archived: true }] };

describe("Transaction list generated contract readers", () => {
  it("uses the list endpoints, encoded query, exact count and archived options through HTTP", async () => {
    let query: string | null = null;
    server.use(
      http.get("http://localhost/api/transactions", ({ request }) => { query = new URL(request.url).searchParams.get("search"); return HttpResponse.json(page); }),
      http.get("http://localhost/api/transactions/filter-options", () => HttpResponse.json(options)),
    );
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
    const signal = new AbortController().signal;
    await expect(readTransactionPage("search=%25+coffee&pageSize=1", signal, transport)).resolves.toEqual(page);
    expect(query).toBe("% coffee");
    await expect(readTransactionFilterOptions(signal, transport)).resolves.toEqual(options);
    const requestJSON = vi.fn().mockResolvedValue(page);
    await expect(readServerPage("pageSize=1", { requestJSON })).resolves.toEqual(page);
    expect(requestJSON).toHaveBeenCalledWith("/api/transactions?pageSize=1", { validate: isTransactionPage });
    requestJSON.mockResolvedValue(options);
    await expect(readServerOptions({ requestJSON })).resolves.toEqual(options);
    expect(requestJSON).toHaveBeenLastCalledWith("/api/transactions/filter-options", { validate: isTransactionFilterOptions });
  });
  it("rejects malformed page/options data, including bad rows after item twenty, without losing typed failures", async () => {
    const full = Array.from({ length: 50 }, (_, index) => ({ ...transaction, id: `id-${index}` }));
    expect(isTransactionPage({ items: full, total: "9007199254740993", page: 1, pageSize: 50, hasNextPage: true })).toBe(true);
    expect(isTransactionPage({ ...page, items: [], total: "2", page: 3, hasNextPage: false })).toBe(true);
    for (const invalid of [
      { ...page, total: 2 }, { ...page, page: 0 }, { ...page, pageSize: 101 }, { ...page, hasNextPage: false },
      { ...page, items: [] }, { ...page, items: [{ ...transaction, occurredAt: "bad" }] },
      { items: [...full.slice(0, 49), { ...transaction, amountMinor: 10 }], total: "50", page: 1, pageSize: 50, hasNextPage: false },
      { items: [transaction, transaction], total: "2", page: 1, pageSize: 2, hasNextPage: false },
    ]) expect(isTransactionPage(invalid)).toBe(false);
    for (const invalid of [{ accounts: null, categories: [] }, { ...options, accounts: [{ ...options.accounts[0], archived: "true" }] }, { ...options, categories: [{ ...options.categories[0], type: "other" }] }]) expect(isTransactionFilterOptions(invalid)).toBe(false);
    expect(isTransactionFilterOptions({ accounts: [], categories: [] })).toBe(true);
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
    server.use(http.get("http://localhost/api/transactions", () => HttpResponse.json({ ...page, total: 2 })));
    await expect(readTransactionPage("", undefined, transport)).rejects.toMatchObject({ kind: "protocol" });
    server.use(http.get("http://localhost/api/transactions", () => HttpResponse.json({ code: "VALIDATION_ERROR", message: "private", fieldErrors: { page: ["invalid"] }, requestId: "list-validation" }, { status: 422, headers: { "X-Request-ID": "list-validation" } })));
    await expect(readTransactionPage("page=0", undefined, transport)).rejects.toMatchObject({ status: 422, requestId: "list-validation", fieldErrors: { page: ["invalid"] } });
  });
});

import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { createServerTransport } from "@/lib/api/server";
import { readAPIError } from "@/lib/api/error";
import { server } from "@/test/mocks/server";
import { archiveAccount, deleteAccount, readBrowserManagedAccounts, unarchiveAccount, updateArchivedAccount } from "./browser";
import { readManagedAccounts } from "./server";

type RequestContext = { request: Request };
const account = { id: "owned", name: "บัญชี", type: "cash", openingBalanceMinor: "-500", balanceMinor: "-500", trackingStartDate: "2026-09-24", version: 2, hasBeenUsed: false, archived: true };
const snapshot = { asOf: "2026-10-26T00:00:00Z", account };
const transport = () => createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
const backend = "http://managed.test";

describe("management boundary", () => {
  it("reads one complete flat snapshot on browser and server and strips private extras", async () => {
    const list = { asOf: snapshot.asOf, accounts: [{ ...account, privateOwner: "secret" }], privateOwner: "secret" };
    server.use(http.get("http://localhost/api/accounts/management", () => HttpResponse.json(list)), http.get(`${backend}/api/accounts/management`, () => HttpResponse.json(list)));
    const serverTransport = createServerTransport({ fetch: globalThis.fetch, internalURL: backend, readCookies: async () => ({ get: () => undefined }) });
    for (const read of [() => readBrowserManagedAccounts(transport()), () => readManagedAccounts(serverTransport)]) {
      expect(await read()).toEqual({ asOf: snapshot.asOf, accounts: [account] });
    }
  });
  it.each([
    { ...snapshot, account: { ...account, archived: undefined } },
    { ...snapshot, asOf: "invalid" },
    { asOf: snapshot.asOf, accounts: null },
  ])("rejects malformed management wire data", async (value) => {
    server.use(http.get("http://localhost/api/accounts/management", () => HttpResponse.json(value)));
    await expect(readBrowserManagedAccounts(transport())).rejects.toMatchObject({ kind: "protocol" });
  });
  it.each(["archive", "unarchive", "archived-metadata"] as const)("sends only the generated %s command fields and validates returned identity/state", async (operation) => {
    let received: unknown;
    const expected = operation === "archive" ? { version: 1, acknowledgedBalanceMinor: "-500" }
      : operation === "unarchive" ? { version: 2 } : { version: 2, name: "ใหม่", type: "bank" };
    const returned = { ...snapshot, account: { ...account, archived: operation !== "unarchive" } };
    const handler = async ({ request }: RequestContext) => { received = await request.json(); return HttpResponse.json({ ...returned, privateOwner: "secret", account: { ...returned.account, privateOwner: "secret" } }); };
    server.use(http.post("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "c".repeat(43) })), http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "c".repeat(43) })), http.post(`http://localhost/api/accounts/owned/${operation}`, handler), http.patch(`http://localhost/api/accounts/owned/${operation}`, handler));
    const run = () => operation === "archive" ? archiveAccount("owned", { version: 1, acknowledgedBalanceMinor: "-500" }, transport())
      : operation === "unarchive" ? unarchiveAccount("owned", { version: 2 }, transport()) : updateArchivedAccount("owned", { version: 2, name: "ใหม่", type: "bank" }, transport());
    expect(await run()).toEqual(returned); expect(received).toEqual(expected);
    server.use(http.post(`http://localhost/api/accounts/owned/${operation}`, () => HttpResponse.json({ ...returned, account: { ...returned.account, id: "foreign" } })), http.patch(`http://localhost/api/accounts/owned/${operation}`, () => HttpResponse.json({ ...returned, account: { ...returned.account, id: "foreign" } })));
    await expect(run()).rejects.toMatchObject({ kind: "protocol" });
  });
  it("uses the no-content transport for permanent delete", async () => {
    const requestVoid = vi.fn().mockResolvedValue(undefined);
    await deleteAccount("a/b", { version: 3 }, { requestVoid });
    expect(requestVoid).toHaveBeenCalledExactlyOnceWith("/api/accounts/a%2Fb", { method: "DELETE", session: "required", body: { version: 3 } });
  });
  it.each([
    { ...snapshot, account: { ...account, archived: false } },
    { ...snapshot, account: { ...account, version: 9 } },
  ])("rejects inconsistent lifecycle success state/version", async (value) => {
    const requestJSON = vi.fn().mockResolvedValue(value);
    await expect(archiveAccount("owned", { version: 1, acknowledgedBalanceMinor: "-500" }, { requestJSON })).rejects.toMatchObject({ kind: "protocol" });
  });
});

function conflict(overrides: Record<string, unknown> = {}, header = "request") {
  return new Response(JSON.stringify({ code: "RESOURCE_CONFLICT", message: "private", fieldErrors: {}, requestId: "request", currentVersion: 2, reason: "balance_changed", asOf: snapshot.asOf,
    currentAccount: { ...account, privateOwner: "secret" }, privateOwner: "secret", ...overrides }), { status: 409, headers: { "Content-Type": "application/json", "X-Request-ID": header } });
}
describe("managed safe conflicts", () => {
  it("retains equal-version balance conflicts and compatibility summary without private data", async () => {
    const error = await readAPIError(conflict());
    expect(error).toMatchObject({ kind: "http", managedAccountConflict: { asOf: snapshot.asOf, reason: "balance_changed", currentVersion: 2, currentAccount: account } });
    if (error.kind !== "http") throw new Error("expected HTTP error");
    expect(error.currentAccount?.version).toBe(2); expect(JSON.stringify(error)).not.toMatch(/secret|private/);
  });
  it.each([{ currentVersion: 3 }, { reason: "other" }, { asOf: "bad" }, { currentAccount: { ...account, archived: "true" } }, { currentAccount: { ...account, archived: undefined } }])("never downgrades malformed lifecycle data to legacy conflict", async (overrides) => {
    expect(await readAPIError(conflict(overrides))).toMatchObject({ kind: "protocol" });
  });
  it("requires header/envelope request identity", async () => {
    expect(await readAPIError(conflict({}, "different"))).toMatchObject({ kind: "protocol" });
  });
});

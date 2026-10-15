import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { createServerTransport } from "@/lib/api/server";
import { readBrowserAccounts } from "@/features/accounts/client";
import { readAccounts } from "@/features/accounts/server";
import { readAPIError } from "@/lib/api/error";
import { server } from "@/test/mocks/server";
import { account, jsonAccountFixtures } from "@/tools/account-schema-fixtures.mjs";
import { detail } from "@/tools/schema-pilot-fixtures.mjs";

const backend = "http://account-schema.test";
const browser = () => createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
const serverBoundary = () => createServerTransport({ fetch: globalThis.fetch, internalURL: backend, readCookies: async () => ({ get: () => undefined }) });

describe("generated Account response HTTP boundaries", () => {
  it.each(jsonAccountFixtures)("matches list acceptance after browser and server JSON parsing: $name", async ({ value, accepted }) => {
    const response = [value];
    server.use(
      http.get("http://localhost/api/accounts", () => HttpResponse.json(response)),
      http.get(`${backend}/api/accounts`, () => HttpResponse.json(response)),
    );
    for (const read of [() => readBrowserAccounts(browser()), () => readAccounts(serverBoundary())]) {
      if (accepted) await expect(read()).resolves.toEqual(response);
      else await expect(read()).rejects.toMatchObject({ kind: "protocol", status: 200 });
    }
  });
});

function conflict(snapshot: unknown, currentVersion: unknown = 1, status = 409, code = "RESOURCE_CONFLICT") {
  return new Response(JSON.stringify({
    code, message: "must stay private", fieldErrors: { version: ["stale"] }, requestId: "par-224",
    currentVersion, currentAccount: snapshot, currentTransaction: detail,
  }), { status, headers: { "Content-Type": "application/json", "X-Request-ID": "par-224" } });
}

describe("Account conflict projection after generated validation", () => {
  it("projects exactly contract fields without retaining snapshot extras or the raw message", async () => {
    const error = await readAPIError(conflict({ ...account, privateField: "secret", nested: { owner: "secret" } }));
    expect(error.kind).toBe("http");
    if (error.kind !== "http") throw new Error("valid envelope was lost");
    expect(error).toMatchObject({ status: 409, code: "RESOURCE_CONFLICT", fieldErrors: { version: ["stale"] }, requestId: "par-224" });
    expect(error.currentAccount).toEqual({
      id: "opaque-account", name: "บัญชีทดสอบ", type: "cash", openingBalanceMinor: "0",
      balanceMinor: "-100", trackingStartDate: "2026-10-12", version: 1, hasBeenUsed: false,
    });
    expect(Object.keys(error.currentAccount ?? {}).sort()).toEqual([
      "balanceMinor", "hasBeenUsed", "id", "name", "openingBalanceMinor", "trackingStartDate", "type", "version",
    ]);
    expect(error.currentTransaction).toEqual(detail);
    expect(JSON.stringify(error)).not.toMatch(/secret|must stay private/);
  });
  it.each(jsonAccountFixtures.filter((fixture) => !fixture.accepted))("omits malformed account but keeps valid HTTP/transaction metadata: $name", async ({ value }) => {
    const error = await readAPIError(conflict(value));
    expect(error).toMatchObject({ kind: "http", status: 409, code: "RESOURCE_CONFLICT", fieldErrors: { version: ["stale"] }, requestId: "par-224" });
    if (error.kind !== "http") throw new Error("valid envelope was lost");
    expect(error.currentAccount).toBeUndefined();
    expect(error.currentTransaction).toEqual(detail);
  });
  it.each([2, "1", null])("omits snapshots when currentVersion does not equal snapshot version: %s", async (currentVersion) => {
    const error = await readAPIError(conflict(account, currentVersion));
    expect(error).toMatchObject({ kind: "http", status: 409, code: "RESOURCE_CONFLICT", requestId: "par-224" });
    if (error.kind !== "http") throw new Error("valid envelope was lost");
    expect(error.currentAccount).toBeUndefined();
  });
  it("omits account snapshots when currentVersion is missing", async () => {
    const response = new Response(JSON.stringify({ code: "RESOURCE_CONFLICT", message: "conflict", fieldErrors: {}, requestId: "par-224", currentAccount: account }), { status: 409, headers: { "Content-Type": "application/json", "X-Request-ID": "par-224" } });
    const error = await readAPIError(response);
    expect(error).toMatchObject({ kind: "http", status: 409, code: "RESOURCE_CONFLICT", requestId: "par-224" });
    if (error.kind !== "http") throw new Error("valid envelope was lost");
    expect(error.currentAccount).toBeUndefined();
  });
  it.each([{ status: 422, code: "RESOURCE_CONFLICT" }, { status: 409, code: "VALIDATION_ERROR" }])("does not admit account snapshots outside the conflict status/code gate: $status $code", async ({ status, code }) => {
    const error = await readAPIError(conflict(account, 1, status, code));
    expect(error).toMatchObject({ kind: "http", status, code, requestId: "par-224" });
    if (error.kind !== "http") throw new Error("valid envelope was lost");
    expect(error.currentAccount).toBeUndefined();
  });
});

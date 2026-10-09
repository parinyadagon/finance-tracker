import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";

import { createAccount, updateAccount } from "./browser";

const account = { id: "11111111-1111-4111-8111-111111111111", name: "ธนาคาร", type: "bank", openingBalanceMinor: "125075", balanceMinor: "125075", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false };

type RecordedAccountRequest = { path: string; body: unknown };

describe("account browser API", () => {
  it("creates and updates through required-session transport with only allowed fields", async () => {
    const requests: RecordedAccountRequest[] = [];
    server.use(
      http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
      http.post("http://localhost/api/accounts", async ({ request }) => {
        requests.push({ path: "create", body: await request.json() });
        return HttpResponse.json(account, { status: 201 });
      }),
      http.patch(`http://localhost/api/accounts/${account.id}`, async ({ request }) => {
        requests.push({ path: "update", body: await request.json() });
        return HttpResponse.json({ ...account, name: "บัญชีใหม่", version: 2 });
      }),
    );
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
    const values = { name: "ธนาคาร", type: "bank", openingBalanceMinor: "125075", trackingStartDate: "2026-09-24" };
    await expect(createAccount(values, transport)).resolves.toEqual(account);
    await expect(updateAccount(account.id, { ...values, name: "บัญชีใหม่", version: 1 }, transport)).resolves.toMatchObject({ version: 2 });
    expect(requests).toEqual([
      { path: "create", body: values },
      { path: "update", body: { ...values, name: "บัญชีใหม่", version: 1 } },
    ]);
  });
});

import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { createBrowserTransport } from "@/lib/api/browser";
import { createServerTransport } from "@/lib/api/server";
import { server } from "@/test/mocks/server";

import { completeOnboarding, prepareOnboarding, readBrowserAccounts } from "@/features/onboarding/api/browser";
import { readAccounts } from "@/features/accounts/server";

const origin = "http://backend.internal";
const account = {
  hasBeenUsed: false,
  id: "account-1",
  name: "เงินสด",
  type: "cash",
  openingBalanceMinor: "-125075",
  balanceMinor: "-125075",
  trackingStartDate: "2026-09-24",
  version: 1,
};

type RecordedOnboardingRequest = { path: string; body: string; cookie: string | null };

describe("onboarding API", () => {
  it("reads active accounts through the server transport", async () => {
    server.use(http.get(`${origin}/api/accounts`, () => HttpResponse.json([account])));
    const transport = createServerTransport({
      fetch: globalThis.fetch,
      internalURL: origin,
      readCookies: async () => ({ get: () => undefined }),
    });
    await expect(readAccounts(transport)).resolves.toEqual([account]);
  });

  it("rejects malformed account summaries", async () => {
    server.use(http.get(`${origin}/api/accounts`, () => HttpResponse.json([{ ...account, version: "1" }])));
    const transport = createServerTransport({
      fetch: globalThis.fetch,
      internalURL: origin,
      readCookies: async () => ({ get: () => undefined }),
    });
    await expect(readAccounts(transport)).rejects.toMatchObject({ kind: "protocol" });
  });

  it("prepares without a body, completes with only four fields, and reads through required session", async () => {
    const requests: RecordedOnboardingRequest[] = [];
    server.use(
      http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
      http.post("http://localhost/api/onboarding/prepare", async ({ request }) => {
        requests.push({ path: "prepare", body: await request.text(), cookie: request.headers.get("Cookie") });
        return new HttpResponse(null, { status: 204 });
      }),
      http.post("http://localhost/api/onboarding/complete", async ({ request }) => {
        requests.push({ path: "complete", body: await request.text(), cookie: request.headers.get("Cookie") });
        return HttpResponse.json(account, { status: 201 });
      }),
      http.get("http://localhost/api/accounts", () => HttpResponse.json([account])),
    );
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: () => undefined });
    await prepareOnboarding(transport);
    await expect(completeOnboarding({ name: "เงินสด", type: "cash", openingBalanceMinor: "-125075", trackingStartDate: "2026-09-24" }, transport)).resolves.toEqual(account);
    await expect(readBrowserAccounts(transport)).resolves.toEqual([account]);
    expect(requests.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: "prepare", body: "" },
      { path: "complete", body: JSON.stringify({ name: "เงินสด", type: "cash", openingBalanceMinor: "-125075", trackingStartDate: "2026-09-24" }) },
    ]);
  });

  it("resets a required session and sends the user to Login on 401", async () => {
    const replace = vi.fn();
    server.use(
      http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
      http.post("http://localhost/api/onboarding/complete", () => HttpResponse.json({
        code: "UNAUTHENTICATED", message: "Unauthorized", fieldErrors: {}, requestId: "expired-123",
      }, { status: 401, headers: { "X-Request-ID": "expired-123" } })),
    );
    const transport = createBrowserTransport({ fetch: globalThis.fetch, replace });
    await expect(completeOnboarding({ name: "เงินสด", type: "cash", openingBalanceMinor: "0", trackingStartDate: "2026-09-24" }, transport)).rejects.toMatchObject({ status: 401 });
    expect(replace).toHaveBeenCalledExactlyOnceWith("/login");
  });
});

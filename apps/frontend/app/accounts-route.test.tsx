import { beforeEach, describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";

import AccountsPage from "@/app/(app)/settings/accounts/page";

const { redirect, readManagedAccounts } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }),
  readManagedAccounts: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/features/accounts/server", () => ({ AccountsPageContent: () => null, readManagedAccounts }));
vi.mock("@/features/auth/server", async () => ({
  classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure,
}));
vi.mock("@/components/errors/route-unavailable", () => ({ RouteUnavailable: () => null }));

beforeEach(() => vi.clearAllMocks());

describe("accounts route", () => {
  it("passes server-read active accounts into the page", async () => {
    const accounts = [{ id: "account-1" }];
    readManagedAccounts.mockResolvedValue(accounts);
    const view = await AccountsPage();
    expect(view.props.initialManagement).toBe(accounts);
    expect(view.props.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("redirects an expired session and presents unavailable API state", async () => {
    readManagedAccounts.mockRejectedValueOnce(APIError.http(401, "UNAUTHENTICATED"));
    await expect(AccountsPage()).rejects.toThrow("redirect:/login");
    readManagedAccounts.mockRejectedValueOnce(APIError.http(503, "INTERNAL_ERROR", {}, "safe-123"));
    const view = await AccountsPage();
    expect(view.props.requestId).toBe("safe-123");
  });
});

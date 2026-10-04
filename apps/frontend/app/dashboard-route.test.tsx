import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import HomePage from "@/app/(app)/page";

const { redirect, readAccounts } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }),
  readAccounts: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/features/accounts/server", () => ({ readAccounts }));
vi.mock("@/features/auth/server", async () => ({
  classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure,
}));

beforeEach(() => vi.clearAllMocks());

describe("Dashboard route composition", () => {
  it("passes the current session's account read into Reporting without caching a previous render", async () => {
    const first = [{ id: "first-owner-account" }];
    const second = [{ id: "second-owner-account" }];
    readAccounts.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    expect((await HomePage()).props.accounts).toBe(first);
    const view = await HomePage();
    expect(view.props.accounts).toBe(second);
    expect(view.props.month).toMatch(/^\d{4}-\d{2}$/);
    expect(readAccounts).toHaveBeenCalledTimes(2);
  });

  it("redirects expired sessions and returns only a safe unavailable state after a failed read", async () => {
    readAccounts.mockRejectedValueOnce(APIError.http(401, "UNAUTHENTICATED"));
    await expect(HomePage()).rejects.toThrow("redirect:/login");
    readAccounts.mockRejectedValueOnce(APIError.http(503, "INTERNAL_ERROR", {}, "safe-dashboard"));
    const view = await HomePage();
    expect(view.props.requestId).toBe("safe-dashboard");
    expect(view.props).not.toHaveProperty("accounts");
  });

  it("does not mask unexpected programming errors as an unavailable account read", async () => {
    const error = new Error("unexpected");
    readAccounts.mockRejectedValue(error);
    await expect(HomePage()).rejects.toBe(error);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import HomePage from "@/app/(app)/page";

const { redirect, readManagedAccounts } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }),
  readManagedAccounts: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/features/accounts/server", () => ({ readManagedAccounts }));
vi.mock("@/features/auth/server", async () => ({
  classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure,
}));

beforeEach(() => vi.clearAllMocks());

describe("Dashboard route composition", () => {
  it("passes the current session's account read into Reporting without caching a previous render", async () => {
    const first = [{ id: "first-owner-account" }];
    const second = [{ id: "second-owner-account" }];
    readManagedAccounts.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    expect((await HomePage()).props.management).toBe(first);
    const view = await HomePage();
    expect(view.props.management).toBe(second);
    expect(view.props.month).toMatch(/^\d{4}-\d{2}$/);
    expect(readManagedAccounts).toHaveBeenCalledTimes(2);
  });

  it("redirects expired sessions and returns only a safe unavailable state after a failed read", async () => {
    readManagedAccounts.mockRejectedValueOnce(APIError.http(401, "UNAUTHENTICATED"));
    await expect(HomePage()).rejects.toThrow("redirect:/login");
    readManagedAccounts.mockRejectedValueOnce(APIError.http(503, "INTERNAL_ERROR", {}, "safe-dashboard"));
    const view = await HomePage();
    expect(view.props.requestId).toBe("safe-dashboard");
    expect(view.props).not.toHaveProperty("management");
  });

  it("does not mask unexpected programming errors as an unavailable account read", async () => {
    const error = new Error("unexpected");
    readManagedAccounts.mockRejectedValue(error);
    await expect(HomePage()).rejects.toBe(error);
  });
});

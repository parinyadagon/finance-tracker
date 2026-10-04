import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import NewIncomePage from "@/app/(app)/transactions/new/page";

const { redirect, readIncomeViews } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }), readIncomeViews: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/features/transactions/server", () => ({ IncomePageContent: () => null, readIncomeViews }));
vi.mock("@/features/auth/server", async () => ({
  classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure,
}));
vi.mock("@/components/errors/route-unavailable", () => ({ RouteUnavailable: () => null }));
beforeEach(() => vi.clearAllMocks());

describe("Income route", () => {
  it("passes authenticated server-read views and a serializable initial clock to the form", async () => {
    const views = { accounts: [], categories: [], recent: [] };
    readIncomeViews.mockResolvedValue(views);
    const view = await NewIncomePage();
    expect(view.props.initialViews).toBe(views);
    expect(view.props.initialNow).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
  it("redirects an expired session and renders safe unavailable state for failed reads", async () => {
    readIncomeViews.mockRejectedValueOnce(APIError.http(401, "UNAUTHENTICATED"));
    await expect(NewIncomePage()).rejects.toThrow("redirect:/login");
    readIncomeViews.mockRejectedValueOnce(APIError.http(503, "INTERNAL_ERROR", {}, "safe-income"));
    expect((await NewIncomePage()).props.requestId).toBe("safe-income");
  });
});

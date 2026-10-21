import { beforeEach, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import NewTransactionPage from "@/app/(app)/transactions/new/page";
const { readTransferViews, redirect } = vi.hoisted(() => ({ readTransferViews: vi.fn(), redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }) }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/features/transactions/server", () => ({ TransferPageContent: () => null, readTransferViews }));
vi.mock("@/features/auth/server", async () => ({ classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure }));
vi.mock("@/components/errors/route-unavailable", () => ({ RouteUnavailable: () => null }));
beforeEach(() => vi.clearAllMocks());
const params = { searchParams: Promise.resolve({ type: "transfer" }) };
it("composes Transfer from server reads with a serializable initial clock", async () => {
  const views = { accounts: [], categories: [], recent: [], preferences: { lastAccountId: null, categoryIds: [] } };
  readTransferViews.mockResolvedValue(views);
  const result = await NewTransactionPage(params);
  expect(result.props.initialViews).toBe(views);
  expect(result.props.initialNow).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});
it("uses the shared protected route boundary for Transfer read errors", async () => {
  readTransferViews.mockRejectedValueOnce(APIError.http(401, "UNAUTHENTICATED"));
  await expect(NewTransactionPage(params)).rejects.toThrow("redirect:/login");
  readTransferViews.mockRejectedValueOnce(APIError.http(503, "INTERNAL_ERROR", {}, "safe-transfer"));
  expect((await NewTransactionPage(params)).props.requestId).toBe("safe-transfer");
});

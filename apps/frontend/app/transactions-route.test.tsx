import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import TransactionsPage from "@/app/(app)/transactions/page";

const { redirect, refresh, readRecentTransactions } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }),
  refresh: vi.fn(), readRecentTransactions: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect, useRouter: () => ({ refresh }) }));
vi.mock("@/features/transactions/server", async () => ({
  RecentTransactions: (await vi.importActual<typeof import("@/features/transactions/recent/recent-transactions")>("@/features/transactions/recent/recent-transactions")).RecentTransactions,
  readRecentTransactions,
}));
vi.mock("@/features/auth/server", async () => ({
  classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure,
}));
beforeEach(() => vi.clearAllMocks());

const transaction: TransactionSummaryResponse = {
  id: "route-income", type: "income", amountMinor: "125075", sourceAccountId: null,
  sourceAccountName: null, destinationAccountId: "route-account", destinationAccountName: "เงินสด",
  categoryId: "route-category", categoryName: "เงินเดือน", note: null,
  occurredAt: "2026-09-29T03:00:00Z", version: 1,
};

describe("Transactions route", () => {
  it("renders the server snapshot and the dedicated create action", async () => {
    readRecentTransactions.mockResolvedValue([transaction]);
    render(await TransactionsPage());
    expect(readRecentTransactions).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "รายการธุรกรรม" })).toBeVisible();
    expect(screen.getByRole("link", { name: "เพิ่มรายการ" })).toHaveAttribute("href", "/transactions/new");
    expect(screen.getByText("+฿1,250.75", { exact: true })).toBeVisible();
  });
  it("renders a genuinely empty successful read", async () => {
    readRecentTransactions.mockResolvedValue([]);
    render(await TransactionsPage());
    expect(screen.getByText("ยังไม่มีรายการ", { exact: true })).toBeVisible();
  });
  it.each([APIError.http(401, "UNAUTHENTICATED"), APIError.protocol(401)])("redirects an expired session", async (error) => {
    readRecentTransactions.mockRejectedValue(error);
    await expect(TransactionsPage()).rejects.toThrow("redirect:/login");
    expect(redirect).toHaveBeenCalledWith("/login");
  });
  it.each([
    [APIError.http(503, "INTERNAL_ERROR", { note: ["private financial detail"] }, "safe-recent"), "safe-recent"],
    [APIError.network(), undefined],
    [APIError.protocol(200), undefined],
  ])("shows safe read failure and refreshes only after an explicit retry", async (error, requestId) => {
    readRecentTransactions.mockRejectedValue(error);
    render(await TransactionsPage());
    expect(screen.getByRole("heading", { name: "เปิดหน้านี้ไม่ได้" })).toBeVisible();
    expect(screen.queryByText("ยังไม่มีรายการ")).not.toBeInTheDocument();
    expect(screen.queryByText(/private financial detail|INTERNAL_ERROR|฿0\.00/)).not.toBeInTheDocument();
    if (requestId) expect(screen.getByText("Request ID:")).toHaveTextContent(requestId);
    else expect(screen.queryByText("Request ID:")).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole("button", { name: "ลองอีกครั้ง" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("does not disguise an unexpected programming error as empty data", async () => {
    const error = new Error("unexpected read defect");
    readRecentTransactions.mockRejectedValue(error);
    await expect(TransactionsPage()).rejects.toBe(error);
  });
});

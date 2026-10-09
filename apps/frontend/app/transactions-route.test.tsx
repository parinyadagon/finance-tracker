import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import type { TransactionListInitial } from "@/features/transactions/server";
const listOptions = { accounts: [], categories: [] };
const listPage = (note: string) => ({ items: [{ id: "server-item", note }], total: "1", page: 1, pageSize: 20, hasNextPage: false });
import TransactionsPage from "@/app/(app)/transactions/page";

const { redirect, readTransactionPage, readTransactionFilterOptions } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }),
  readTransactionPage: vi.fn(), readTransactionFilterOptions: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect }));
type TransactionListContentProps = { initial: TransactionListInitial };

vi.mock("@/features/transactions/server", async () => ({
  ...(await vi.importActual<typeof import("@/features/transactions/list/query")>("@/features/transactions/list/query")),
  ...(await vi.importActual<typeof import("@/features/transactions/list/transaction-list-state")>("@/features/transactions/list/transaction-list-state")),
  readTransactionPage, readTransactionFilterOptions,
  TransactionListContent: ({ initial }: TransactionListContentProps) => <div>{initial.page?.items.map((item) => <p key={item.id}>{item.note}</p>)}{initial.failure && <p>{initial.failure.message} {initial.failure.requestId}</p>}<input aria-label="คำค้นจาก URL" defaultValue={new URLSearchParams(initial.query).get("search") ?? ""} /></div>,
}));
vi.mock("@/features/auth/server", async () => ({
  classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure,
}));
beforeEach(() => { vi.clearAllMocks(); readTransactionPage.mockResolvedValue(listPage("ข้อมูล server")); readTransactionFilterOptions.mockResolvedValue(listOptions); });

describe("Transactions list Server Page", () => {
  it("keeps an active draft when a late RSC read updates the same route", async () => {
    const params = { search: "URL เดิม" };
    const { rerender } = render(await TransactionsPage({ searchParams: Promise.resolve(params) }));
    const input = screen.getByLabelText("คำค้นจาก URL");
    fireEvent.change(input, { target: { value: "draft ที่กำลังแก้" } });
    readTransactionPage.mockResolvedValue(listPage("snapshot ใหม่"));
    rerender(await TransactionsPage({ searchParams: Promise.resolve(params) }));
    expect(screen.getByText("snapshot ใหม่")).toBeVisible();
    expect(screen.getByLabelText("คำค้นจาก URL")).toBe(input);
    expect(input).toHaveValue("draft ที่กำลังแก้");
  });
  it("uses async searchParams for the initial API read and preserves the query for hydration", async () => {
    render(await TransactionsPage({ searchParams: Promise.resolve({ search: "กาแฟ %", page: "2", pageSize: "1" }) }));
    expect(readTransactionPage).toHaveBeenCalledWith("page=2&pageSize=1&search=%E0%B8%81%E0%B8%B2%E0%B9%81%E0%B8%9F+%25");
    expect(readTransactionFilterOptions).toHaveBeenCalledOnce();
    expect(screen.getByText("ข้อมูล server")).toBeVisible();
    expect(screen.getByLabelText("คำค้นจาก URL")).toHaveValue("กาแฟ %");
  });
  it.each([{ page: "0" }, { search: ["a", "b"] }, { unknown: "private" }])("preserves an invalid URL as a safe correctable error without querying it", async (query) => {
    render(await TransactionsPage({ searchParams: Promise.resolve(query) }));
    expect(screen.getByText(/ตัวกรองใน URL ไม่ถูกต้อง/)).toBeVisible();
    expect(screen.queryByText("ข้อมูล server")).not.toBeInTheDocument();
    expect(readTransactionPage).not.toHaveBeenCalled();
    expect(readTransactionFilterOptions).not.toHaveBeenCalled();
  });
  it.each([APIError.http(401, "UNAUTHENTICATED"), APIError.protocol(401)])("redirects expired sessions from initial reads", async (error) => {
    readTransactionPage.mockRejectedValue(error);
    await expect(TransactionsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login");
  });
  it.each([APIError.http(503, "INTERNAL_ERROR", { note: ["private detail"] }, "safe-list"), APIError.network(), APIError.protocol(200)])("passes safe failure with the unchanged URL to the retry Container", async (error) => {
    readTransactionPage.mockRejectedValue(error);
    render(await TransactionsPage({ searchParams: Promise.resolve({ search: "เดิม" }) }));
    expect(screen.queryByText(/private detail|INTERNAL_ERROR|ข้อมูล server/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("คำค้นจาก URL")).toHaveValue("เดิม");
    if (error.kind === "http") expect(screen.getByText(/safe-list/)).toBeVisible();
  });
  it("does not disguise a programming defect as an empty list", async () => {
    const error = new Error("programming defect"); readTransactionPage.mockRejectedValue(error);
    await expect(TransactionsPage({ searchParams: Promise.resolve({}) })).rejects.toBe(error);
  });
});

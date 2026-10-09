import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import type { TransactionEditInitial } from "@/features/transactions/server";
import EditPage from "@/app/(app)/transactions/[id]/edit/page";
const detail = { id: "33333333-3333-4333-8333-333333333333", note: "เงินเดือน" };
const snapshot = { transaction: detail };

const { read, redirect } = vi.hoisted(() => ({ read: vi.fn(), redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }) }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/features/auth/server", async () => ({ classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure }));
type TransactionEditContentProps = { id: string; initial: TransactionEditInitial; returnTo: string };

vi.mock("@/features/transactions/server", async () => ({
  ...(await vi.importActual<typeof import("@/features/transactions/edit/navigation")>("@/features/transactions/edit/navigation")),
  readTransactionEditViews: read,
  TransactionEditContent: ({ id, initial, returnTo }: TransactionEditContentProps) => <div data-testid="edit" data-id={id}><a href={returnTo}>กลับรายการ</a><p>{initial.snapshot?.transaction.note}</p><p>{initial.failure?.message}</p></div>,
}));
beforeEach(() => { vi.clearAllMocks(); read.mockResolvedValue(snapshot); });

it("reads the requested detail on the Server Page and preserves a safe list query", async () => {
  render(await EditPage({ params: Promise.resolve({ id: detail.id }), searchParams: Promise.resolve({ returnTo: "/transactions?search=coffee&page=2" }) }));
  expect(read).toHaveBeenCalledWith(detail.id);
  expect(screen.getByText("เงินเดือน")).toBeVisible();
  expect(screen.getByRole("link", { name: "กลับรายการ" })).toHaveAttribute("href", "/transactions?search=coffee&page=2");
});
it.each(["https://evil.example", "//evil.example", "/transactions/../settings", ["/transactions", "https://evil.example"]])("rejects an unsafe return location %s", async (returnTo) => {
  render(await EditPage({ params: Promise.resolve({ id: detail.id }), searchParams: Promise.resolve({ returnTo }) }));
  expect(screen.getByRole("link")).toHaveAttribute("href", "/transactions");
});
it.each([APIError.http(401, "UNAUTHENTICATED"), APIError.protocol(401)])("redirects an expired initial session", async (error) => {
  read.mockRejectedValue(error);
  await expect(EditPage({ params: Promise.resolve({ id: detail.id }), searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login");
});
it("passes a safe initial failure without exposing a foreign transaction", async () => {
  read.mockRejectedValue(APIError.http(404, "NOT_FOUND", { note: ["PRIVATE"] }));
  render(await EditPage({ params: Promise.resolve({ id: detail.id }), searchParams: Promise.resolve({}) }));
  expect(screen.queryByText(/PRIVATE|เงินเดือน/)).not.toBeInTheDocument();
  expect(screen.getByTestId("edit")).toBeVisible();
});

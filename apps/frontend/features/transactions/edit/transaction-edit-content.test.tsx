import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { now } from "@/features/transactions/model/fixtures.test-support";
import { snapshot, detail } from "./fixtures.test-support";
import { TransactionEditContent } from "./transaction-edit-content";

const { replace, refresh } = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

it("hydrates fields/version, saves exact changes, invalidates views and restores the list query", async () => {
  const update = vi.fn().mockResolvedValue({ ...detail, amountMinor: "15025", version: 2 });
  const invalidate = vi.fn().mockResolvedValue(undefined);
  render(<TransactionEditContent id={detail.id} initial={{ snapshot }} returnTo="/transactions?search=coffee&page=2" initialNow={now} update={update} invalidate={invalidate} />);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1250.75");
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("เงินเดือน");
  expect(screen.getByText("Version 1")).toBeVisible();
  fireEvent.change(screen.getByLabelText("จำนวนเงิน (บาท)"), { target: { value: "150.25" } });
  fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith(detail.id, expect.objectContaining({ type: "income", amountMinor: "15025", version: 1 }), expect.any(AbortSignal)));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/transactions?search=coffee&page=2"));
  expect(invalidate).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledOnce();
});

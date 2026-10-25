import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AdjustmentReasonContent } from "@/features/transactions/edit/adjustment-reason-content";
import { account, transaction } from "@/features/transactions/model/fixtures.test-support";
import { ReconciliationContent } from "./reconciliation-content";
import { ReconciliationProvider } from "./operation";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
describe("server form readiness", () => {
  it("renders the saved reason truthfully and prevents editing or submitting before hydration", () => {
    const base = { ...transaction, type: "adjustment", note: "เหตุผลที่บันทึก", categoryId: null, categoryName: null, sourceAccountArchived: false, destinationAccountArchived: false, categoryArchived: false };
    const html = document.createElement("div");
    html.innerHTML = renderToString(<AdjustmentReasonContent transaction={base} returnTo="/transactions" />);
    expect(html.querySelector("textarea")).toHaveValue("เหตุผลที่บันทึก");
    expect(html.querySelector("textarea")).toBeDisabled();
    expect(html.querySelector('button[type="submit"]')).toBeDisabled();
    expect(html.querySelector('[role="status"]')).toHaveTextContent("กำลังเตรียมฟอร์ม");
    expect(html).not.toHaveTextContent("กำลังบันทึก");
  });
  it("keeps reconciliation controls noninteractive until the client form owner is ready", () => {
    const html = document.createElement("div");
    html.innerHTML = renderToString(<ReconciliationProvider><ReconciliationContent initialAccounts={[account]} initialNow="2026-10-24T10:00:00Z" accountId={account.id} invalidSelection={false} /></ReconciliationProvider>);
    for (const selector of ['input[name="actualBalance"]', 'textarea[name="reason"]', 'button[type="submit"]', '[role="combobox"]']) expect(html.querySelector(selector)).toBeDisabled();
    expect(html.querySelector('[role="status"]')).toHaveTextContent("กำลังเตรียมฟอร์ม");
    expect(html).not.toHaveTextContent("กำลังบันทึก");
  });
});

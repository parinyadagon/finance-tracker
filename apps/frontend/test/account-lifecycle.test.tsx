import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { TransactionLifecycleProvider, useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import { AccountsPageContent } from "@/features/accounts/accounts-page-content";
import type { AccountManagement, ManagedAccount } from "@/features/accounts/model";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
type SavedSnapshot = { asOf: string; account: ManagedAccount };
const account: ManagedAccount = { id: "one", name: "เงินสด", type: "cash", openingBalanceMinor: "0", balanceMinor: "0", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false, archived: false };
const other: ManagedAccount = { ...account, id: "two", name: "ธนาคาร", type: "bank" };
const snapshot = (...accounts: ManagedAccount[]): AccountManagement => ({ asOf: "2026-10-26T00:00:00Z", accounts });
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function Revision() { const lifecycle = useTransactionLifecycle(); return <button onClick={() => void lifecycle?.confirmedChange()}>external change</button>; }

describe("account lifecycle workspace", () => {
  it("parks the primary dirty draft while collision rename sends metadata only and requires a separate unarchive", async () => {
    const archived = { ...other, archived: true };
    let latest = snapshot(account, archived);
    const unarchive = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { name: ["duplicate"] }));
    const rename = vi.fn(async () => { latest = snapshot(account, { ...archived, name: "ชื่อใหม่", version: 2 }); return { asOf: latest.asOf, account: latest.accounts[1] }; });
    const user = userEvent.setup();
    render(<AccountsPageContent initialManagement={latest} today="2026-10-26" unarchive={unarchive} rename={rename} read={async () => latest} />);
    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" })); await user.clear(screen.getByLabelText("ชื่อบัญชี")); await user.type(screen.getByLabelText("ชื่อบัญชี"), "primary draft"); await user.click(screen.getByRole("button", { name: "ปิด" }));
    await user.click(screen.getByRole("button", { name: "นำกลับมาใช้งาน ธนาคาร" })); await user.click(screen.getByRole("button", { name: "ยืนยันนำกลับมาใช้งาน" }));
    await user.click(screen.getByRole("button", { name: "เปลี่ยนชื่อบัญชีที่เก็บไว้" })); await user.clear(screen.getByLabelText("ชื่อบัญชี")); await user.type(screen.getByLabelText("ชื่อบัญชี"), "ชื่อใหม่");
    expect(screen.getByLabelText("ยอดตั้งต้น (บาท)")).toBeDisabled(); expect(screen.getByLabelText("วันที่เริ่มติดตาม")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    expect(rename).toHaveBeenCalledExactlyOnceWith("two", { version: 1, name: "ชื่อใหม่", type: "bank" }); expect(unarchive).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" })); expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("primary draft");
  });
  it.each(["0", "1000", "-500"])("confirms the exact observed signed balance %s and uses the complete admitted read", async (balanceMinor) => {
    const selected = { ...account, balanceMinor };
    const saved = { ...selected, archived: true, version: 2 };
    const archive = vi.fn().mockResolvedValue({ asOf: snapshot().asOf, account: saved });
    const read = vi.fn().mockResolvedValue(snapshot(saved, other));
    const user = userEvent.setup();
    render(<AccountsPageContent initialManagement={snapshot(selected, other)} today="2026-10-26" archive={archive} read={read} />);
    await user.click(screen.getByRole("button", { name: "เก็บบัญชี เงินสด" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).queryByText("ยอดไม่เป็นศูนย์")).toBe(balanceMinor === "0" ? null : within(dialog).getByText("ยอดไม่เป็นศูนย์"));
    await user.click(within(dialog).getByRole("button", { name: "ยืนยันเก็บบัญชี" }));
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(archive).toHaveBeenCalledExactlyOnceWith("one", { version: 1, acknowledgedBalanceMinor: balanceMinor });
    expect(screen.getByRole("region", { name: "บัญชีที่เก็บไว้" })).toHaveTextContent("เงินสด");
    expect(screen.queryByRole("link", { name: "ปรับยอดบัญชีให้ตรงกับเงินจริง" })).toBeInTheDocument();
  });
  it("serializes native double events and blocks Escape/cancel until delivery settles", async () => {
    const pending = deferred<SavedSnapshot>();
    const archive = vi.fn(() => pending.promise);
    render(<AccountsPageContent initialManagement={snapshot(account, other)} today="2026-10-26" archive={archive} read={async () => snapshot({ ...account, archived: true }, other)} />);
    fireEvent.click(screen.getByRole("button", { name: "เก็บบัญชี เงินสด" }));
    const confirm = screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    expect(archive).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeVisible();
    await act(async () => pending.resolve({ asOf: snapshot().asOf, account: { ...account, archived: true } }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "จัดการบัญชีการเงิน" })).toHaveFocus();
  });
  it("distinguishes acknowledged mutation from a failed list refresh", async () => {
    const archive = vi.fn().mockResolvedValue({ asOf: snapshot().asOf, account: { ...account, archived: true } });
    const read = vi.fn().mockRejectedValue(APIError.network());
    const user = userEvent.setup();
    render(<AccountsPageContent initialManagement={snapshot(account, other)} today="2026-10-26" archive={archive} read={read} />);
    await user.click(screen.getByRole("button", { name: "เก็บบัญชี เงินสด" }));
    await user.click(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" }));
    expect(await screen.findByText(/เก็บบัญชีแล้ว แต่โหลดรายการล่าสุดไม่ได้/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "เก็บบัญชี เงินสด" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" }));
    expect(archive).toHaveBeenCalledOnce();
  });
  it("keeps unknown delivery blocked through a failed read and requires an explicit new decision", async () => {
    const archive = vi.fn().mockRejectedValue(APIError.network());
    const saved = { ...account, archived: true, version: 2 };
    const read = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue(snapshot(saved, other));
    const user = userEvent.setup();
    render(<AccountsPageContent initialManagement={snapshot(account, other)} today="2026-10-26" archive={archive} read={read} />);
    await user.click(screen.getByRole("button", { name: "เก็บบัญชี เงินสด" }));
    await user.click(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" }));
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    expect(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    expect(await screen.findByText(/ข้อมูลปัจจุบันไม่ยืนยันผล/)).toBeVisible();
    expect(archive).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่" }));
    expect(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" })).toBeEnabled();
    expect(archive).toHaveBeenCalledOnce();
  });
  it("fences equal-version balance change once and waits for current admission across failed and second-revision reads", async () => {
    const afterFence = deferred<AccountManagement>(), superseded = deferred<AccountManagement>(), current = deferred<AccountManagement>();
    const changed = { ...account, balanceMinor: "1000" };
    const read = vi.fn().mockResolvedValueOnce(snapshot(changed, other)).mockImplementationOnce(() => afterFence.promise)
      .mockImplementationOnce(() => superseded.promise).mockImplementationOnce(() => current.promise);
    const invalidate = vi.fn().mockResolvedValue(undefined);
    const archive = vi.fn().mockRejectedValue(APIError.network());
    const user = userEvent.setup();
    render(<TransactionLifecycleProvider invalidate={invalidate}><Revision /><AccountsPageContent initialManagement={snapshot(account, other)} today="2026-10-26" archive={archive} read={read} /></TransactionLifecycleProvider>);
    await user.click(screen.getByRole("button", { name: "เก็บบัญชี เงินสด" }));
    await user.click(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" }));
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    expect(invalidate).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่" })).not.toBeInTheDocument();
    await act(async () => afterFence.reject(APIError.network()));
    expect(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    fireEvent.click(screen.getByRole("button", { name: "external change", hidden: true }));
    await act(async () => {});
    await act(async () => superseded.resolve(snapshot({ ...changed, balanceMinor: "9999" }, other)));
    expect(screen.queryByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่" })).not.toBeInTheDocument();
    await act(async () => current.resolve(snapshot({ ...changed, balanceMinor: "2000" }, other)));
    expect(await screen.findByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" })).toBeDisabled();
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(archive).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "ใช้ข้อมูลล่าสุดเพื่อตัดสินใจใหม่" }));
    await user.click(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" }));
    expect(archive).toHaveBeenLastCalledWith("one", { version: 1, acknowledgedBalanceMinor: "2000" });
  });
  it.each(["archive", "delete"] as const)("keeps raw editor text when another context performs %s", async (action) => {
    const latest = action === "archive" ? snapshot({ ...account, archived: true, version: 2 }, other) : snapshot(other);
    const user = userEvent.setup();
    render(<AccountsPageContent initialManagement={snapshot(account, other)} today="2026-10-26" update={vi.fn().mockRejectedValue(APIError.http(404, "NOT_FOUND"))} read={async () => latest} />);
    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    await user.clear(screen.getByLabelText("ชื่อบัญชี")); await user.type(screen.getByLabelText("ชื่อบัญชี"), "draft เดิม");
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("draft เดิม");
    expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
    if (action === "archive") {
      expect(await screen.findByText(/เงินสด · เก็บไว้/)).toBeVisible();
      await user.click(screen.getByRole("button", { name: "โหลดข้อมูลล่าสุด" }));
      expect(screen.getByLabelText("ยอดตั้งต้น (บาท)")).toBeDisabled();
      expect(screen.queryByRole("link", { name: "ปรับยอดบัญชีให้ตรงกับเงินจริง" })).not.toBeInTheDocument();
    } else expect(await screen.findByText("ไม่พบบัญชีในข้อมูลล่าสุด")).toBeVisible();
  });
  it.each(["resolve", "reject"] as const)("ignores late %s and finally after session reset", async (outcome) => {
    const pending = deferred<SavedSnapshot>(); const archive = vi.fn(() => pending.promise);
    const user = userEvent.setup();
    render(<TransactionLifecycleProvider invalidate={async () => {}}><AccountsPageContent initialManagement={snapshot(account, other)} today="2026-10-26" archive={archive} /></TransactionLifecycleProvider>);
    await user.click(screen.getByRole("button", { name: "เก็บบัญชี เงินสด" }));
    await user.click(screen.getByRole("button", { name: "ยืนยันเก็บบัญชี" }));
    act(() => clearBrowserSessionState());
    await act(async () => { if (outcome === "resolve") pending.resolve({ asOf: snapshot().asOf, account }); else pending.reject(APIError.network()); });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.queryByText("เก็บบัญชีแล้ว")).not.toBeInTheDocument();
    expect(screen.queryByText(/ยังยืนยันผลไม่ได้/)).not.toBeInTheDocument();
  });
});

import { selectDate } from "@/test/controls";
import { dateDisplay, parseDateValue } from "@/components/ui/date-value";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";

import { AccountsPageContent as AccountWorkspace } from "./accounts-page-content";
import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import type { AccountsWorkspaceArgs } from "./use-accounts-workspace";

function snapshot(accounts: readonly AccountSummaryResponse[]) {
  return { asOf: "2026-09-29T00:00:00Z", accounts: accounts.map((account) => ({ ...account, archived: false })) };
}
type TestAccountInputs = { initialAccounts: AccountSummaryResponse[]; read?: () => Promise<AccountSummaryResponse[]> };
type TestAccountsProps = Omit<AccountsWorkspaceArgs, "initialManagement" | "read"> & TestAccountInputs;
function AccountsPageContent({ initialAccounts, create, update, read, ...props }: TestAccountsProps) {
  const current = { accounts: initialAccounts };
  const createAndRead: NonNullable<AccountsWorkspaceArgs["create"]> | undefined = create && (async (values) => {
    const saved = await create(values); current.accounts = [...current.accounts, saved]; return saved;
  });
  const updateAndRead: NonNullable<AccountsWorkspaceArgs["update"]> | undefined = update && (async (id, values) => {
    const saved = await update(id, values); current.accounts = current.accounts.map((account) => account.id === id ? saved : account); return saved;
  });
  return <AccountWorkspace {...props} initialManagement={snapshot(initialAccounts)} create={createAndRead} update={updateAndRead} read={async () => snapshot(read ? await read() : current.accounts)} />;
}

const first = { id: "11111111-1111-4111-8111-111111111111", name: "เงินสด", type: "cash", openingBalanceMinor: "-125075", balanceMinor: "-125075", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false, archived: false };
const second = { id: "22222222-2222-4222-8222-222222222222", name: "ธนาคาร", type: "bank", openingBalanceMinor: "0", balanceMinor: "0", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false, archived: false };

describe("AccountsPageContent", () => {
  it("locks original balance and tracking date for a used account while allowing name and type edits", async () => {
    const used = { ...first, hasBeenUsed: true, balanceMinor: "1000" };
    const update = vi.fn().mockResolvedValue({ ...used, name: "เงินสดใหม่", version: 2 });
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[used]} today="2026-09-29" update={update} />);
    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    expect(screen.getByLabelText("ยอดตั้งต้น (บาท)")).toBeDisabled();
    expect(screen.getByLabelText("วันที่เริ่มติดตาม")).toBeDisabled();
    expect(screen.getByLabelText("ชื่อบัญชี")).toBeEnabled();
    await user.clear(screen.getByLabelText("ชื่อบัญชี"));
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "เงินสดใหม่");
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith(first.id, {
      name: "เงินสดใหม่", type: first.type, openingBalanceMinor: first.openingBalanceMinor,
      trackingStartDate: first.trackingStartDate, version: first.version,
    }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));
    expect(screen.getByLabelText("ยอดตั้งต้น (บาท)")).toBeEnabled();
    expect(screen.getByLabelText("วันที่เริ่มติดตาม")).toBeEnabled();
  });
  it.each(["create", "update"] as const)("locks every field during %s and restores the blank form after success", async (operation) => {
    const saved = { ...second, id: operation === "update" ? first.id : second.id, name: "ธนาคารใหม่", openingBalanceMinor: "125075", balanceMinor: "125075", trackingStartDate: "2026-09-26", version: operation === "update" ? 2 : 1 };
    let resolveSave!: (account: typeof second) => void;
    const save = vi.fn(() => new Promise<typeof second>((resolve) => { resolveSave = resolve; }));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={save} update={save} />);
    await user.click(screen.getByRole("button", { name: operation === "update" ? "แก้ไข เงินสด" : "เพิ่มบัญชีใหม่" }));

    const name = screen.getByLabelText("ชื่อบัญชี");
    const balance = screen.getByLabelText("ยอดตั้งต้น (บาท)");
    const date = screen.getByLabelText("วันที่เริ่มติดตาม");
    const bank = screen.getByRole("button", { name: "ธนาคาร" });
    const cash = screen.getByRole("button", { name: "เงินสด" });
    const wallet = screen.getByRole("button", { name: "กระเป๋าเงิน" });
    const submit = screen.getByRole("button", { name: operation === "update" ? "บันทึกการแก้ไข" : "เพิ่มบัญชี" });
    await user.clear(name);
    await user.type(name, "ธนาคารใหม่");
    await user.click(bank);
    await user.clear(balance);
    await user.type(balance, "1,250.75");
    await selectDate(user, date, "2026-09-26");
    await user.click(submit);
    await waitFor(() => expect(save).toHaveBeenCalledOnce());

    for (const control of [name, balance, date, bank, cash, wallet, submit]) expect(control).toBeDisabled();
    await user.type(name, "ชื่อระหว่างรอ");
    await user.type(balance, "9");
    await user.click(date);
    expect(screen.queryByRole("dialog", { name: "เลือกวันที่เริ่มติดตาม" })).not.toBeInTheDocument();
    await user.click(wallet);
    await user.click(submit);
    expect(name).toHaveValue("ธนาคารใหม่");
    expect(balance).toHaveValue("1,250.75");
    expect(date).toHaveTextContent(dateDisplay.format(parseDateValue("2026-09-26")!));
    expect(bank).toHaveAttribute("aria-pressed", "true");
    const values = {
      name: "ธนาคารใหม่", type: "bank", openingBalanceMinor: "125075", trackingStartDate: "2026-09-26",
    };
    expect(save).toHaveBeenCalledExactlyOnceWith(...(operation === "update" ? [first.id, { ...values, version: 1 }] : [values]));

    await act(async () => resolveSave(saved));
    expect(await screen.findByRole("heading", { name: "ธนาคารใหม่" })).toBeVisible();
    expect(screen.getAllByText("฿1,250.75")).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("");
    expect(screen.getByLabelText("ยอดตั้งต้น (บาท)")).toHaveValue("0.00");
    expect(screen.getByLabelText("วันที่เริ่มติดตาม")).toHaveTextContent(dateDisplay.format(parseDateValue("2026-09-26")!));
    expect(screen.getByRole("button", { name: "ธนาคาร" })).toHaveAttribute("aria-pressed", "false");
  });

  it("shows accounts and creates an additional account with exact minor units", async () => {
    const create = vi.fn().mockResolvedValue(second);
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={create} />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    await user.click(screen.getByRole("button", { name: "ปิด" }));
    expect(screen.getAllByText("−฿1,250.75")).toHaveLength(2);
    expect(screen.getByText(/24\/09\/2026/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "  ธนาคาร  ");
    await user.click(screen.getByRole("button", { name: "ธนาคาร" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));

    expect(create).toHaveBeenCalledWith({ name: "ธนาคาร", type: "bank", openingBalanceMinor: "0", trackingStartDate: "2026-09-26" });
    expect(screen.getByText("บัญชีเพิ่มแล้ว")).toBeVisible();
    expect(screen.getByText("ธนาคาร", { selector: "h3" })).toBeVisible();
  });

  it.each(["name", "type", "openingBalance", "trackingStartDate"] as const)("unlocks and focuses repeated client validation errors for %s", async (field) => {
    const create = vi.fn();
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[]} today="2026-09-26" create={create} />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    const name = screen.getByLabelText("ชื่อบัญชี");
    const balance = screen.getByLabelText("ยอดตั้งต้น (บาท)");
    const date = screen.getByLabelText("วันที่เริ่มติดตาม");
    const cash = screen.getByRole("button", { name: "เงินสด" });
    const bank = screen.getByRole("button", { name: "ธนาคาร" });
    await user.type(name, "ธนาคาร");
    await user.click(bank);
    if (field === "name") await user.clear(name);
    if (field === "type") await user.click(bank);
    if (field === "openingBalance") {
      await user.clear(balance);
      await user.type(balance, "invalid");
    }
    if (field === "trackingStartDate") await user.click(screen.getByRole("button", { name: "ล้างวันที่เริ่มติดตาม" }));
    const target = { name, type: cash, openingBalance: balance, trackingStartDate: date }[field];
    const disabledWhenFocused: boolean[] = [];
    target.addEventListener("focus", () => disabledWhenFocused.push(target.matches(":disabled")));

    for (let attempt = 0; attempt < 2; attempt++) {
      await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));
      await waitFor(() => expect(target).toHaveFocus());
      for (const control of [name, balance, date, cash, bank]) expect(control).toBeEnabled();
    }
    expect(disabledWhenFocused).toEqual([false, false]);
    expect(create).not.toHaveBeenCalled();
    expect(name).toHaveValue(field === "name" ? "" : "ธนาคาร");
    expect(balance).toHaveValue(field === "openingBalance" ? "invalid" : "0.00");
    expect(date).toHaveTextContent(field === "trackingStartDate" ? "เลือกวันที่" : dateDisplay.format(parseDateValue("2026-09-26")!));
  });

  it("focuses the first type option when type validation fails", async () => {
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[]} today="2026-09-26" />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    await user.type(screen.getByLabelText("ชื่อบัญชี"), "เงินสด");
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));

    expect(screen.getByRole("button", { name: "เงินสด" })).toHaveFocus();
  });

  it("focuses the name input after resetting an account draft", async () => {
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" />);

    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    await user.click(screen.getByRole("button", { name: "ปิด" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("");
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveFocus();
  });

  it("keeps draft and shows the latest account after a version conflict", async () => {
    const latest = { ...first, name: "เงินสดใหม่", version: 2 };
    const update = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT", {}, "req-1", latest));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" update={update} read={async () => [latest]} />);

    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    const name = screen.getByLabelText("ชื่อบัญชี");
    await user.clear(name);
    await user.type(name, "ชื่อที่ฉันแก้");
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));

    expect(update).toHaveBeenCalledWith(first.id, expect.objectContaining({ name: "ชื่อที่ฉันแก้", version: 1 }));
    expect(await screen.findByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    expect(await screen.findByText(/เงินสดใหม่ ·/)).toBeVisible();
    expect(name).toHaveValue("ชื่อที่ฉันแก้");
    await user.click(screen.getByRole("button", { name: "โหลดข้อมูลล่าสุด" }));
    expect(name).toHaveValue("เงินสดใหม่");
  });

  it("keeps the active draft while a save is pending and then conflicts", async () => {
    const latest = { ...first, name: "เงินสดใหม่", version: 2 };
    let rejectSave!: (error: unknown) => void;
    const update = vi.fn(() => new Promise<typeof first>((_resolve, reject) => { rejectSave = reject; }));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first, second]} today="2026-09-26" update={update} />);

    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    const name = screen.getByLabelText("ชื่อบัญชี");
    await user.clear(name);
    await user.type(name, "ชื่อที่ฉันแก้");
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await waitFor(() => expect(update).toHaveBeenCalledOnce());

    expect(screen.getByText("เพิ่มบัญชีใหม่", { selector: "button" })).toBeDisabled();
    expect(screen.getByText("แก้ไข ธนาคาร", { selector: "button" })).toBeDisabled();
    expect(name).toHaveValue("ชื่อที่ฉันแก้");
    const controls = [name, screen.getByLabelText("ยอดตั้งต้น (บาท)"), screen.getByLabelText("วันที่เริ่มติดตาม"), screen.getByRole("button", { name: "เงินสด" })];
    for (const control of controls) expect(control).toBeDisabled();

    await act(async () => rejectSave(APIError.http(409, "RESOURCE_CONFLICT", {}, "req-1", latest)));
    expect(await screen.findByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible();
    expect(name).toHaveValue("ชื่อที่ฉันแก้");
    expect(screen.getByText("แก้ไข ธนาคาร", { selector: "button" })).toBeEnabled();
    for (const control of controls) expect(control).toBeEnabled();
    expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
  });

  it("keeps account selection locked while refreshing", async () => {
    let resolveRead!: (accounts: typeof first[]) => void;
    const read = vi.fn(() => new Promise<typeof first[]>((resolve) => { resolveRead = resolve; }));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first, second]} today="2026-09-26" read={read} />);

    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    const name = screen.getByLabelText("ชื่อบัญชี");
    await user.clear(name);
    await user.type(name, "ชื่อที่ฉันแก้");
    await user.click(screen.getByRole("button", { name: "ปิด" }));
    await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" }));
    await waitFor(() => expect(read).toHaveBeenCalledOnce());

    expect(screen.getByText("เพิ่มบัญชีใหม่", { selector: "button" })).toBeDisabled();
    expect(screen.queryByText("แก้ไข ธนาคาร", { selector: "button" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("กำลังโหลดบัญชีและยอดล่าสุด");
    expect(name).toHaveValue("ชื่อที่ฉันแก้");

    await act(async () => resolveRead([first, second]));
    expect(screen.getByText("แก้ไข ธนาคาร", { selector: "button" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("ชื่อที่ฉันแก้");
  });

  it("updates an account using its observed version and displays the saved result", async () => {
    const saved = { ...first, name: "บัญชีใหม่", openingBalanceMinor: "0", balanceMinor: "0", version: 2 };
    const update = vi.fn().mockResolvedValue(saved);
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" update={update} />);

    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    await user.clear(screen.getByLabelText("ชื่อบัญชี"));
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "บัญชีใหม่");
    await user.clear(screen.getByLabelText("ยอดตั้งต้น (บาท)"));
    await user.type(screen.getByLabelText("ยอดตั้งต้น (บาท)"), "0.00");
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));

    expect(update).toHaveBeenCalledWith(first.id, {
      name: "บัญชีใหม่", type: "cash", openingBalanceMinor: "0", trackingStartDate: "2026-09-24", version: 1,
    });
    expect(await screen.findByText("บันทึกการแก้ไขแล้ว")).toBeVisible();
    expect(screen.getByRole("heading", { name: "บัญชีใหม่" })).toBeVisible();
  });

  it("unlocks the draft before focusing a delayed server validation error and allows retry", async () => {
    let rejectSave!: (error: unknown) => void;
    const create = vi.fn(() => new Promise<typeof second>((_resolve, reject) => { rejectSave = reject; }));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={create} />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    const name = screen.getByLabelText("ชื่อบัญชี");
    const balance = screen.getByLabelText("ยอดตั้งต้น (บาท)");
    const date = screen.getByLabelText("วันที่เริ่มติดตาม");
    const bank = screen.getByRole("button", { name: "ธนาคาร" });
    const submit = screen.getByRole("button", { name: "เพิ่มบัญชี" });
    await user.type(name, "ธนาคาร");
    await user.click(bank);
    await user.click(submit);
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(name).toBeDisabled();

    await act(async () => rejectSave(APIError.http(422, "VALIDATION_ERROR", { name: ["duplicate"] })));
    expect(await screen.findByText("ชื่อบัญชีนี้ถูกใช้แล้ว")).toBeVisible();
    await waitFor(() => {
      for (const control of [name, balance, date, bank, submit]) expect(control).toBeEnabled();
      expect(name).toHaveFocus();
    });
    expect(name).toHaveValue("ธนาคาร");
    expect(balance).toHaveValue("0.00");
    expect(date).toHaveTextContent(dateDisplay.format(parseDateValue("2026-09-26")!));
    expect(bank).toHaveAttribute("aria-pressed", "true");

    create.mockResolvedValueOnce({ ...second, name: "ธนาคารใหม่", trackingStartDate: "2026-09-26" });
    await user.clear(name);
    await user.type(name, "ธนาคารใหม่");
    await user.click(submit);
    expect(await screen.findByRole("heading", { name: "ธนาคารใหม่" })).toBeVisible();
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenLastCalledWith({
      name: "ธนาคารใหม่", type: "bank", openingBalanceMinor: "0", trackingStartDate: "2026-09-26",
    });
  });

  it("keeps the draft and focuses a server validation error", async () => {
    const create = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { name: ["duplicate"] }));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={create} />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    await user.type(screen.getByLabelText("ชื่อบัญชี"), "เงินสดใหม่");
    await user.click(screen.getByRole("button", { name: "เงินสด" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));

    expect(await screen.findByText("ชื่อบัญชีนี้ถูกใช้แล้ว")).toBeVisible();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveFocus();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("เงินสดใหม่");
  });

  it("requires a status check after an unknown network outcome", async () => {
    let rejectSave!: (error: unknown) => void;
    const create = vi.fn(() => new Promise<typeof second>((_resolve, reject) => { rejectSave = reject; }));
    const read = vi.fn().mockResolvedValue([first, second]);
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={create} read={read} />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    await user.type(screen.getByLabelText("ชื่อบัญชี"), "ธนาคาร");
    await user.click(screen.getByRole("button", { name: "ธนาคาร" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    const controls = [screen.getByLabelText("ชื่อบัญชี"), screen.getByLabelText("ยอดตั้งต้น (บาท)"), screen.getByLabelText("วันที่เริ่มติดตาม"), screen.getByRole("button", { name: "ธนาคาร" })];
    for (const control of controls) expect(control).toBeDisabled();
    await act(async () => rejectSave(APIError.network()));

    expect(await screen.findByText(/ยังยืนยันผลไม่ได้/)).toBeVisible();
    for (const control of controls) expect(control).toBeEnabled();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("ธนาคาร");
    expect(screen.getByRole("button", { name: "เพิ่มบัญชี" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    expect(read).toHaveBeenCalledOnce();
    expect(screen.getByText("บัญชีที่ใช้งาน")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "เพิ่มบัญชี" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "โหลดข้อมูลล่าสุด" }));
    expect(screen.getByRole("button", { name: "เพิ่มบัญชี" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("อ่านข้อมูลล่าสุดแล้ว");
    expect(screen.getByRole("status")).toBeVisible();
    expect(create).toHaveBeenCalledOnce();
  });
  it("preserves draft and validation when closing and reopening the same operation", async () => {
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" />);
    const trigger = screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" });
    await user.click(trigger);
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "draft บัญชี");
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));
    expect(await screen.findByText("กรุณาเลือกประเภทบัญชี")).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("draft บัญชี");
    expect(screen.getByText("กรุณาเลือกประเภทบัญชี")).toBeVisible();
  });

  it("requires explicit discard to replace a dirty draft, with Continue initially focused", async () => {
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first, second]} today="2026-09-26" />);
    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    await user.clear(screen.getByLabelText("ชื่อบัญชี"));
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "งานที่ยังไม่บันทึก");
    await user.click(screen.getByRole("button", { name: "ปิด" }));
    await user.click(screen.getByRole("button", { name: "แก้ไข ธนาคาร" }));
    expect(screen.getByRole("alertdialog")).toHaveAccessibleName("ทิ้งข้อมูลที่กรอกไว้?");
    await waitFor(() => expect(screen.getByRole("button", { name: "กรอกต่อ" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "กรอกต่อ" }));
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("งานที่ยังไม่บันทึก");
    await user.click(screen.getByRole("button", { name: "ปิด" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));
    await user.click(screen.getByRole("button", { name: "ทิ้งข้อมูล" }));
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "ปิด" }));
    expect(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" })).toHaveFocus();
  });

  it("keeps the dialog open for Escape and close actions during a pending save", async () => {
    let resolve!: (account: typeof first) => void;
    const create = vi.fn(() => new Promise<typeof first>((done) => { resolve = done; }));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[]} today="2026-09-26" create={create} />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "เงินสด");
    await user.click(screen.getByRole("button", { name: "เงินสด" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "ปิดหน้าต่าง" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "ปิด" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "เพิ่มบัญชีการเงิน" })).toBeVisible();
    await act(async () => resolve(first));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" })).toHaveFocus();
  });

  it("closes the Calendar before the containing account dialog on Escape", async () => {
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[]} today="2026-09-26" />);
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));
    const date = screen.getByLabelText("วันที่เริ่มติดตาม");
    await user.click(date);
    expect(screen.getByRole("dialog", { name: "เลือกวันที่เริ่มติดตาม" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "เลือกวันที่เริ่มติดตาม" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "เพิ่มบัญชีการเงิน" })).toBeVisible();
    expect(date).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

});

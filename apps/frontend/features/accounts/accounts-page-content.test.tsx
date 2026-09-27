import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";

import { AccountsPageContent } from "./accounts-page-content";

const first = { id: "11111111-1111-4111-8111-111111111111", name: "เงินสด", type: "cash", openingBalanceMinor: "-125075", balanceMinor: "-125075", trackingStartDate: "2026-09-24", version: 1 };
const second = { id: "22222222-2222-4222-8222-222222222222", name: "ธนาคาร", type: "bank", openingBalanceMinor: "0", balanceMinor: "0", trackingStartDate: "2026-09-24", version: 1 };

describe("AccountsPageContent", () => {
  it("shows accounts and creates an additional account with exact minor units", async () => {
    const create = vi.fn().mockResolvedValue(second);
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={create} />);

    expect(screen.getAllByText("−฿1,250.75")).toHaveLength(2);
    expect(screen.getByText(/24\/09\/2026/)).toBeVisible();
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "  ธนาคาร  ");
    await user.click(screen.getByRole("button", { name: "ธนาคาร" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));

    expect(create).toHaveBeenCalledWith({ name: "ธนาคาร", type: "bank", openingBalanceMinor: "0", trackingStartDate: "2026-09-26" });
    expect(screen.getByText("บัญชีเพิ่มแล้ว")).toBeVisible();
    expect(screen.getByText("ธนาคาร", { selector: "h3" })).toBeVisible();
  });

  it("focuses the first type option when type validation fails", async () => {
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[]} today="2026-09-26" />);

    await user.type(screen.getByLabelText("ชื่อบัญชี"), "เงินสด");
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));

    expect(screen.getByRole("button", { name: "เงินสด" })).toHaveFocus();
  });

  it("focuses the name input after resetting an account draft", async () => {
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" />);

    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" }));

    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("");
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveFocus();
  });

  it("keeps draft and shows the latest account after a version conflict", async () => {
    const latest = { ...first, name: "เงินสดใหม่", version: 2 };
    const update = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT", {}, "req-1", latest));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" update={update} />);

    await user.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    const name = screen.getByLabelText("ชื่อบัญชี");
    await user.clear(name);
    await user.type(name, "ชื่อที่ฉันแก้");
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));

    expect(update).toHaveBeenCalledWith(first.id, expect.objectContaining({ name: "ชื่อที่ฉันแก้", version: 1 }));
    expect(await screen.findByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible();
    expect(screen.getByText(/เงินสดใหม่ ·/)).toBeVisible();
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

    expect(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "แก้ไข ธนาคาร" })).toBeDisabled();
    expect(name).toHaveValue("ชื่อที่ฉันแก้");

    await act(async () => rejectSave(APIError.http(409, "RESOURCE_CONFLICT", {}, "req-1", latest)));
    expect(await screen.findByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible();
    expect(name).toHaveValue("ชื่อที่ฉันแก้");
    expect(screen.getByRole("button", { name: "แก้ไข ธนาคาร" })).toBeEnabled();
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
    await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" }));
    await waitFor(() => expect(read).toHaveBeenCalledOnce());

    expect(screen.getByRole("button", { name: "เพิ่มบัญชีใหม่" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "แก้ไข ธนาคาร" })).toBeDisabled();
    expect(name).toHaveValue("ชื่อที่ฉันแก้");

    await act(async () => resolveRead([first, second]));
    expect(screen.getByRole("button", { name: "แก้ไข ธนาคาร" })).toBeEnabled();
    expect(name).toHaveValue("ชื่อที่ฉันแก้");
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

  it("keeps the draft and focuses a server validation error", async () => {
    const create = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { name: ["duplicate"] }));
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={create} />);

    await user.type(screen.getByLabelText("ชื่อบัญชี"), "เงินสดใหม่");
    await user.click(screen.getByRole("button", { name: "เงินสด" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));

    expect(await screen.findByText("ชื่อบัญชีนี้ถูกใช้แล้ว")).toBeVisible();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveFocus();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("เงินสดใหม่");
  });

  it("requires a status check after an unknown network outcome", async () => {
    const create = vi.fn().mockRejectedValue(APIError.network());
    const read = vi.fn().mockResolvedValue([first, second]);
    const user = userEvent.setup();
    render(<AccountsPageContent initialAccounts={[first]} today="2026-09-26" create={create} read={read} />);

    await user.type(screen.getByLabelText("ชื่อบัญชี"), "ธนาคาร");
    await user.click(screen.getByRole("button", { name: "ธนาคาร" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มบัญชี" }));

    expect(await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("ธนาคาร");
    expect(screen.getByRole("button", { name: "เพิ่มบัญชี" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "ตรวจสถานะบัญชี" }));
    expect(read).toHaveBeenCalledOnce();
    expect(screen.getByText("บัญชีที่ใช้งาน")).toBeVisible();
    expect(screen.getByRole("button", { name: "เพิ่มบัญชี" })).toBeEnabled();
    expect(create).toHaveBeenCalledOnce();
  });
});

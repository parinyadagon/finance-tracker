import { selectValue } from "@/test/controls";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { clearBrowserSessionState } from "@/lib/api/browser";
import type { TransferViews } from "@/features/transactions/api/browser";
import { TransferPageContent } from "./transfer-page-content";
import { TransferIntentProvider } from "./transfer-intent-provider";
import { account, now, transaction } from "@/features/transactions/model/fixtures.test-support";

const destination = { ...account, id: "55555555-5555-4555-8555-555555555555", name: "ธนาคาร" };

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

type TransferAttempt = { key: string; payload: unknown };

it("restores a lost-response intent after page navigation and replays one mutation", async () => {
  const attempts: TransferAttempt[] = [];
  const records = new Set<string>();
  const create = vi.fn(async (payload, key: string) => {
    attempts.push({ key, payload }); records.add(key);
    if (attempts.length === 1) throw APIError.network();
    return { id: transaction.id, version: 1 };
  });
  const user = userEvent.setup();
  const initialViews: TransferViews = { accounts: [account, destination], categories: [], recent: [] };
  const read = vi.fn().mockResolvedValue(initialViews);
  const page = <TransferPageContent initialViews={initialViews} initialNow={now} clock={() => new Date(now)} create={create} read={read} />;
  const layout = render(<TransferIntentProvider>{page}</TransferIntentProvider>);
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "1,250.75");
  await user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "  เงินเดือน  ");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
  layout.rerender(<TransferIntentProvider><p>รายการ</p></TransferIntentProvider>);
  layout.rerender(<TransferIntentProvider><TransferPageContent initialViews={{ accounts: [], categories: [], recent: [transaction] }}
    initialNow={now} clock={() => new Date(now)} create={create} read={read} /></TransferIntentProvider>);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("1,250.75");
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("  เงินเดือน  ");
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
  expect(screen.getByLabelText("บัญชีต้นทาง")).toHaveTextContent(account.name);
  expect(screen.getByLabelText("บัญชีปลายทาง")).toHaveTextContent(destination.name);
  await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
  await screen.findByText("บันทึกการโอนเงินแล้ว");
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(attempts[1]).toEqual(attempts[0]); expect(records.size).toBe(1);
});

it("restores off-page server validation without warning and starts a corrected intent with a new key", async () => {
  let reject!: (error: unknown) => void;
  const create = vi.fn().mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }))
    .mockResolvedValue({ id: transaction.id, version: 1 });
  const views: TransferViews = { accounts: [account, destination], categories: [], recent: [] };
  const page = <TransferPageContent initialViews={views} initialNow={now} clock={() => new Date(now)} create={create} read={vi.fn().mockResolvedValue(views)} />;
  const layout = render(<TransferIntentProvider>{page}</TransferIntentProvider>);
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "1,250.75");
  await user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "  เงินเดือน  ");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  layout.rerender(<TransferIntentProvider><p>รายการ</p></TransferIntentProvider>);
  await act(async () => reject(APIError.http(422, "VALIDATION_ERROR", { amountMinor: ["invalid"] })));
  const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  layout.rerender(<TransferIntentProvider>{page}</TransferIntentProvider>);
  const amount = screen.getByLabelText("จำนวนเงิน (บาท)");
  await waitFor(() => expect(amount).toHaveFocus());
  expect(amount).toBeEnabled(); expect(amount).toHaveValue("1,250.75");
  expect(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)")).toHaveValue("  เงินเดือน  ");
  await user.clear(amount); await user.type(amount, "10");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  await screen.findByText("บันทึกการโอนเงินแล้ว");
  expect(create.mock.calls[1][1]).not.toBe(create.mock.calls[0][1]);
});

type CreatedTransfer = { id: string; version: number };

it("keeps a pending request alive off-page and consumes its success only once", async () => {
  let complete!: (result: CreatedTransfer) => void;
  const create = vi.fn(() => new Promise<CreatedTransfer>((resolve) => { complete = resolve; }));
  const read = vi.fn().mockResolvedValue({ accounts: [account, destination], categories: [], recent: [transaction] });
  const page = <TransferPageContent initialViews={{ accounts: [account, destination], categories: [], recent: [] }} initialNow={now}
    clock={() => new Date(now)} create={create} read={read} />;
  const layout = render(<TransferIntentProvider>{page}</TransferIntentProvider>);
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "10");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  layout.rerender(<TransferIntentProvider><p>รายการ</p></TransferIntentProvider>);
  layout.rerender(<TransferIntentProvider>{page}</TransferIntentProvider>);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("10");
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toBeDisabled();
  await user.click(screen.getByRole("button", { name: /บันทึกการโอนเงิน/ }));
  expect(create).toHaveBeenCalledOnce();
  layout.rerender(<TransferIntentProvider><p>รายการ</p></TransferIntentProvider>);
  await act(async () => complete({ id: transaction.id, version: 1 }));
  expect(read).not.toHaveBeenCalled();
  layout.rerender(<TransferIntentProvider>{page}</TransferIntentProvider>);
  await screen.findByText("บันทึกการโอนเงินแล้ว");
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("");
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  layout.rerender(<TransferIntentProvider><p>รายการ</p></TransferIntentProvider>);
  layout.rerender(<TransferIntentProvider>{page}</TransferIntentProvider>);
  expect(screen.queryByText("บันทึกการโอนเงินแล้ว")).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledOnce(); expect(create).toHaveBeenCalledOnce();
});

it("warns before unloading an unresolved intent on any app page and stops after replay", async () => {
  const create = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ id: transaction.id, version: 1 });
  const views: TransferViews = { accounts: [account, destination], categories: [], recent: [] };
  const page = <TransferPageContent initialViews={views} initialNow={now} clock={() => new Date(now)} create={create} read={vi.fn().mockResolvedValue(views)} />;
  const layout = render(<TransferIntentProvider>{page}</TransferIntentProvider>);
  const unload = () => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
  expect(unload()).toBe(false);
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "10");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
  expect(unload()).toBe(true);
  layout.rerender(<TransferIntentProvider><p>รายการ</p></TransferIntentProvider>);
  expect(unload()).toBe(true);
  layout.rerender(<TransferIntentProvider>{page}</TransferIntentProvider>);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("10");
  await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
  await screen.findByText("บันทึกการโอนเงินแล้ว");
  expect(unload()).toBe(false);
});

it("clears the unload guard synchronously on session reset and ignores a late response", async () => {
  let complete!: (result: CreatedTransfer) => void;
  const create = vi.fn(() => new Promise<CreatedTransfer>((resolve) => { complete = resolve; }));
  const views: TransferViews = { accounts: [account, destination], categories: [], recent: [] };
  const page = <TransferPageContent initialViews={views} initialNow={now} clock={() => new Date(now)} create={create} read={vi.fn().mockResolvedValue(views)} />;
  const layout = render(<TransferIntentProvider>{page}</TransferIntentProvider>);
  const user = userEvent.setup();
  await selectValue(user, screen.getByLabelText("บัญชีต้นทาง"), account.id);
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), destination.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "10");
  await user.click(screen.getByRole("button", { name: "บันทึกการโอนเงิน" }));
  const unload = () => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
  expect(unload()).toBe(true);
  act(() => { clearBrowserSessionState(); expect(unload()).toBe(false); });
  layout.rerender(<TransferIntentProvider><p>Login</p></TransferIntentProvider>);
  await act(async () => complete({ id: transaction.id, version: 1 }));
  layout.rerender(<TransferIntentProvider>{page}</TransferIntentProvider>);
  expect(screen.getByLabelText("จำนวนเงิน (บาท)")).toHaveValue("");
  expect(screen.queryByText("บันทึกการโอนเงินแล้ว")).not.toBeInTheDocument();
  expect(unload()).toBe(false); expect(create).toHaveBeenCalledOnce();
});

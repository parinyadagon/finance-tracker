import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { StrictMode, type ReactNode } from "react";
import { toast, Toaster } from "@/components/ui/toast";
import { ThemeProvider } from "@/providers/theme-provider";
import { APIError } from "@/lib/api/error";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { detail } from "@/features/transactions/edit/fixtures.test-support";
import type { readTransactionDetail } from "@/features/transactions/api/browser";
import type { undoTransaction } from "@/features/transactions/api/lifecycle";
import { TransactionLifecycleProvider, useTransactionLifecycle } from "./transaction-lifecycle-provider";

const { refresh, replace } = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
const base = Date.parse("2026-10-07T12:00:00Z"), token = "A".repeat(43);
const deleted = { undoToken: token, undoExpiresAt: "2026-10-07T12:00:10Z", serverTime: "2026-10-07T12:00:00Z" };
// JSDOM has no native Pointer Capture; browser coverage uses the real API.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: () => {} });
  Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: () => {} });
});
afterAll(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
  Reflect.deleteProperty(HTMLElement.prototype, "releasePointerCapture");
});
type TriggerProps = { suffix?: string; returnTo?: string };

function Trigger({ suffix = "", returnTo }: TriggerProps) {
  const lifecycle = useTransactionLifecycle();
  return <button onClick={() => lifecycle?.requestDelete({ ...detail, id: suffix || detail.id }, returnTo)}>ลบ{suffix}</button>;
}
function setup(options: Partial<Parameters<typeof TransactionLifecycleProvider>[0]> = {}, children: ReactNode = <Trigger />) {
  const remove = vi.fn().mockResolvedValue(deleted), restore = vi.fn().mockResolvedValue({ ...detail, version: 3 }), read = vi.fn().mockResolvedValue(detail), invalidate = vi.fn().mockResolvedValue(undefined);
  const props = { remove, restore, read, invalidate, clock: () => base, ...options };
  const result = render(<StrictMode><ThemeProvider initialTheme="light"><TransactionLifecycleProvider {...props}>{children}</TransactionLifecycleProvider></ThemeProvider></StrictMode>);
  return { ...result, user: userEvent.setup(), ...props };
}
async function confirm(user: ReturnType<typeof userEvent.setup>) { await user.click(screen.getByRole("button", { name: "ลบ" })); await user.click(screen.getByRole("button", { name: "ยืนยันลบ" })); }
function deferred<T>() {
  let complete: (value: T) => void = () => { throw new Error("Deferred promise not initialized"); };
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, complete };
}
beforeEach(() => { refresh.mockClear(); replace.mockClear(); window.history.replaceState(null, "", "/transactions"); });
afterEach(() => { toast.close(); vi.restoreAllMocks(); });

it("confirms the saved representation, issues one Delete and Undo, and refreshes only after success", async () => {
  const s = setup(); await s.user.click(screen.getByRole("button", { name: "ลบ" }));
  expect(screen.getByRole("alertdialog")).toHaveTextContent("จำนวนเงิน"); expect(s.remove).not.toHaveBeenCalled();
  await s.user.click(screen.getByRole("button", { name: "ยืนยันลบ" }));
  await waitFor(() => expect(s.remove).toHaveBeenCalledOnce());
  await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(s.restore).toHaveBeenCalledOnce());
  expect(vi.mocked(s.restore).mock.calls[0][0]).toBe(token); expect(vi.mocked(s.remove).mock.calls[0].slice(0, 2)).toEqual([detail.id, detail.version]);
  await waitFor(() => expect(s.invalidate).toHaveBeenCalledTimes(2));
});

it("requires a fresh read and new confirmation after version conflict", async () => {
  const remove = vi.fn().mockRejectedValueOnce(APIError.http(409, "RESOURCE_CONFLICT")).mockResolvedValue(deleted);
  const read = vi.fn().mockResolvedValue({ ...detail, version: 7, note: "ข้อมูลล่าสุด" });
  const s = setup({ remove, read }); await confirm(s.user);
  expect(await screen.findByRole("button", { name: "โหลดข้อมูลล่าสุด" })).toBeVisible();
  expect(remove).toHaveBeenCalledOnce(); await s.user.click(screen.getByRole("button", { name: "โหลดข้อมูลล่าสุด" }));
  expect(await screen.findByText("ข้อมูลล่าสุด")).toBeVisible(); expect(remove).toHaveBeenCalledOnce();
  await s.user.click(screen.getByRole("button", { name: "ยืนยันลบ" }));
  await waitFor(() => expect(remove).toHaveBeenCalledTimes(2)); expect(remove.mock.calls[1][1]).toBe(7);
});

it("locks duplicate Delete and Undo events before the next render", async () => {
  const deletion = deferred<typeof deleted>(), restoration = deferred<typeof detail>();
  const remove = vi.fn(() => deletion.promise), restore = vi.fn(() => restoration.promise);
  const s = setup({ remove, restore });
  await s.user.click(screen.getByRole("button", { name: "ลบ" }));
  const confirmButton = screen.getByRole("button", { name: "ยืนยันลบ" });
  act(() => { fireEvent.click(confirmButton); fireEvent.click(confirmButton); });
  expect(remove).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "กำลังลบ…" })).toBeDisabled();
  await act(async () => deletion.complete(deleted));
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  const undo = await screen.findByRole("button", { name: "Undo" });
  act(() => { fireEvent.click(undo); fireEvent.click(undo); });
  expect(restore).toHaveBeenCalledOnce();
  expect(restore.mock.calls[0]).toEqual([token, expect.any(AbortSignal)]);
  await act(async () => restoration.complete({ ...detail, version: 3 }));
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
});

it("allows Undo retry only after a missing latest read and explicit user action", async () => {
  const restore = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ ...detail, version: 3 });
  const read = vi.fn().mockRejectedValue(APIError.http(404, "NOT_FOUND"));
  const s = setup({ restore, read });
  await confirm(s.user);
  await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  const check = await screen.findByRole("button", { name: "ตรวจข้อมูลล่าสุด" });
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  await s.user.click(check);
  expect(await screen.findByText("รายการยังไม่กลับมา สามารถลอง Undo อีกครั้งได้")).toBeVisible();
  expect(read).toHaveBeenCalledWith(detail.id, expect.any(AbortSignal));
  expect(restore).toHaveBeenCalledOnce();
  await s.user.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
  expect(restore).toHaveBeenCalledTimes(2);
  expect(restore.mock.calls[1][0]).toBe(token);
});

it.each(["reset", "unmount"])("aborts a pending Delete recovery read on %s and ignores its late result", async (end) => {
  const latest = deferred<typeof detail>();
  const read = vi.fn<typeof readTransactionDetail>(() => latest.promise);
  const remove = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT"));
  const s = setup({ read, remove });
  await confirm(s.user);
  await s.user.click(await screen.findByRole("button", { name: "โหลดข้อมูลล่าสุด" }));
  const signal = read.mock.calls[0][1];
  expect(signal?.aborted).toBe(false);
  if (end === "reset") act(() => clearBrowserSessionState());
  else s.unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => latest.complete({ ...detail, version: 7, note: "late read" }));
  expect(screen.queryByText("late read")).not.toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(s.invalidate).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalledOnce();
});

it.each(["reset", "unmount"])("aborts a pending Undo on %s and ignores its late success", async (end) => {
  const latest = deferred<typeof detail>();
  const restore = vi.fn<typeof undoTransaction>(() => latest.promise);
  const s = setup({ restore });
  await confirm(s.user);
  await waitFor(() => expect(s.invalidate).toHaveBeenCalledOnce());
  await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  const signal = restore.mock.calls[0][1];
  if (end === "reset") act(() => clearBrowserSessionState());
  else s.unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => latest.complete({ ...detail, version: 3 }));
  expect(screen.queryByText("Undo สำเร็จ")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  expect(s.invalidate).toHaveBeenCalledOnce();
});

it("keeps Undo usable while refresh fails and retries only invalidation", async () => {
  const invalidate = vi.fn().mockRejectedValueOnce(new Error("secret")).mockResolvedValue(undefined);
  const s = setup({ invalidate }); await confirm(s.user);
  expect(await screen.findByRole("button", { name: "Undo" })).toBeVisible();
  await s.user.click(await screen.findByRole("button", { name: "โหลดอีกครั้ง" }));
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2)); expect(s.remove).toHaveBeenCalledOnce(); expect(s.restore).not.toHaveBeenCalled();
});

it("reads after lost Delete response without inventing a recoverable token or sending again", async () => {
  const remove = vi.fn().mockRejectedValue(APIError.network()), read = vi.fn().mockRejectedValue(APIError.http(404, "NOT_FOUND"));
  const s = setup({ remove, read }); await confirm(s.user);
  await s.user.click(await screen.findByRole("button", { name: "โหลดข้อมูลล่าสุด" }));
  expect(await screen.findByText(/จะกู้ Undo จากคำขอนี้ไม่ได้/)).toBeVisible(); expect(remove).toHaveBeenCalledOnce(); expect(s.restore).not.toHaveBeenCalled();
});

it("resolves lost Undo response through an active latest representation without restoring twice", async () => {
  const restore = vi.fn().mockRejectedValue(APIError.network()), read = vi.fn().mockResolvedValue({ ...detail, version: 3 });
  const s = setup({ restore, read }); await confirm(s.user); await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  await s.user.click(await screen.findByRole("button", { name: "ตรวจข้อมูลล่าสุด" }));
  await waitFor(() => expect(read).toHaveBeenCalledOnce()); expect(restore).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole("button", { name: "ตรวจข้อมูลล่าสุด" })).not.toBeInTheDocument());
});

it("expires on the server deadline without extending the window on rerender or hover", async () => {
  let instant = base; const s = setup({ clock: () => instant }); await confirm(s.user);
  const undo = await screen.findByRole("button", { name: "Undo" }); await s.user.hover(undo);
  act(() => undo.focus()); await s.user.keyboard("{Escape}");
  expect(undo).toBeVisible();
  instant = base + 10000;
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument(), { timeout: 1500 });
  expect(s.restore).not.toHaveBeenCalled();
});

it("retains independent capabilities across child navigation and clears them on session reset", async () => {
  const second = "ffffffff-ffff-ffff-ffff-ffffffffffff";
  const s = setup({}, <><Trigger /><Trigger suffix={second} /></>); await confirm(s.user);
  await s.user.click(screen.getByRole("button", { name: `ลบ${second}` })); await s.user.click(screen.getByRole("button", { name: "ยืนยันลบ" }));
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(2));
  act(() => clearBrowserSessionState());
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
  expect(s.remove).toHaveBeenCalledTimes(2);
});

it("ignores a Delete success arriving after the authenticated session ends", async () => {
  let resolve!: (result: typeof deleted) => void;
  const remove = vi.fn(() => new Promise<typeof deleted>((done) => { resolve = done; }));
  const s = setup({ remove }); await confirm(s.user); act(() => clearBrowserSessionState());
  await act(async () => resolve(deleted)); expect(s.invalidate).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
});

it.each([-15000, 15000])("uses monotonic elapsed time despite %s ms client clock skew and a wall-clock jump", async skew => {
  let elapsed = 0;
  const wall = vi.spyOn(Date, "now").mockReturnValue(base + skew);
  vi.spyOn(performance, "now").mockImplementation(() => elapsed);
  const s = setup({ clock: undefined }); await confirm(s.user);
  expect(await screen.findByRole("button", { name: "Undo" })).toBeEnabled();
  elapsed = 9000; wall.mockReturnValue(base + skew + 3600000);
  await waitFor(() => expect(screen.getByText("Undo ได้อีก 1 วินาที")).toBeVisible());
  await s.user.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(s.restore).toHaveBeenCalledOnce());
});
it("uses a reduced remaining window from the response instead of starting a new ten seconds", async () => {
  let elapsed = 0;
  const remove = vi.fn().mockResolvedValue({ ...deleted, serverTime: "2026-10-07T12:00:08Z" });
  const s = setup({ remove, clock: () => elapsed }); await confirm(s.user);
  expect(await screen.findByText("Undo ได้อีก 2 วินาที")).toBeVisible();
  elapsed = 2000;
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
  expect(s.restore).not.toHaveBeenCalled();
});
it("treats server expiry as authoritative when a response arrives late", async () => {
  const restore = vi.fn().mockRejectedValue(APIError.http(410, "UNDO_EXPIRED"));
  const s = setup({ restore }); await confirm(s.user); await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Undo ใช้ไม่ได้แล้ว กรุณาตรวจรายการล่าสุด")).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
  expect(restore).toHaveBeenCalledOnce();
});
it("retains read recovery after the monotonic deadline without reusing a token", async () => {
  let elapsed = 0;
  const restore = vi.fn().mockRejectedValue(APIError.network()), read = vi.fn().mockResolvedValue({ ...detail, version: 3 });
  const s = setup({ restore, read, clock: () => elapsed }); await confirm(s.user); await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  await screen.findByRole("button", { name: "ตรวจข้อมูลล่าสุด" }); elapsed = 10000;
  await waitFor(() => expect(screen.getByText("Undo ได้อีก 0 วินาที")).toBeVisible());
  await s.user.click(screen.getByRole("button", { name: "ตรวจข้อมูลล่าสุด" }));
  await waitFor(() => expect(read).toHaveBeenCalledOnce()); expect(restore).toHaveBeenCalledOnce();
});

it("keeps expired in-flight Undo recovery read-only after a late unknown result", async () => {
  let elapsed = 0;
  const response = deferred<typeof detail>();
  const restore = vi.fn(() => response.promise.then(() => { throw APIError.network(); }));
  const read = vi.fn().mockRejectedValue(APIError.http(404, "NOT_FOUND"));
  const s = setup({ restore, read, clock: () => elapsed });
  await confirm(s.user);
  await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  elapsed = 10000;
  await waitFor(() => expect(screen.getByText("Undo ได้อีก 0 วินาที")).toBeVisible());
  expect(screen.getByRole("button", { name: "กำลังตรวจ…" })).toBeDisabled();
  await act(async () => response.complete(detail));
  await s.user.click(await screen.findByRole("button", { name: "ตรวจข้อมูลล่าสุด" }));
  expect(await screen.findByText("ไม่พบรายการที่ใช้งานได้ และช่วง Undo สิ้นสุดแล้ว")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  expect(restore).toHaveBeenCalledOnce();
});

it.each(["reset", "unmount"])("aborts a pending Undo recovery read on %s and ignores its late result", async (end) => {
  const latest = deferred<typeof detail>();
  const read = vi.fn<typeof readTransactionDetail>(() => latest.promise);
  const restore = vi.fn().mockRejectedValue(APIError.network());
  const s = setup({ read, restore });
  await confirm(s.user);
  await s.user.click(await screen.findByRole("button", { name: "Undo" }));
  await s.user.click(await screen.findByRole("button", { name: "ตรวจข้อมูลล่าสุด" }));
  const signal = read.mock.calls[0][1];
  if (end === "reset") act(() => clearBrowserSessionState());
  else s.unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => latest.complete({ ...detail, version: 3 }));
  expect(screen.queryByText("ตรวจแล้วรายการกลับมาใช้งานได้")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "ตรวจข้อมูลล่าสุด" })).not.toBeInTheDocument();
  expect(s.invalidate).toHaveBeenCalledOnce();
  expect(restore).toHaveBeenCalledOnce();
});

it("returns to the page after the last Undo succeeds through direct Tab entry", async () => {
  const s = setup(); await confirm(s.user);
  const undo = await screen.findByRole("button", { name: "Undo" });
  const pageButton = screen.getByRole("button", { name: "ลบ" });
  act(() => pageButton.focus());
  await s.user.tab();
  await s.user.tab();
  expect(undo).toHaveFocus();
  await s.user.keyboard("{Enter}");
  await waitFor(() => expect(s.restore).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
  expect(pageButton).toHaveFocus();
});

it("returns to the page when the last directly clicked Undo notification expires", async () => {
  let instant = base;
  const s = setup({ clock: () => instant }); await confirm(s.user);
  await screen.findByRole("button", { name: "Undo" });
  const pageButton = screen.getByRole("button", { name: "ลบ" });
  act(() => pageButton.focus());
  await s.user.click(screen.getByText("ลบรายการแล้ว"));
  expect(document.activeElement?.closest("[data-slot=toast]")).not.toBeNull();
  instant = base + 10000;
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument(), { timeout: 1500 });
  expect(pageButton).toHaveFocus();
  expect(s.restore).not.toHaveBeenCalled();
});

it("leaves document focus available when the protected region has no connected return control", async () => {
  const notifications = [{ id: "focus-return", content: <button>Protected action</button> }];
  const result = render(<Toaster protectedNotifications={notifications}><button>Page control</button></Toaster>);
  const user = userEvent.setup();
  act(() => screen.getByRole("button", { name: "Page control" }).focus());
  await user.keyboard("{F6}");
  const region = screen.getByRole("region", { name: "รายการที่ Undo หรือ ตรวจข้อมูลล่าสุดได้" });
  expect(region).toHaveFocus();
  result.rerender(<Toaster protectedNotifications={notifications} />);
  expect(fireEvent.keyDown(region, { key: "Tab", shiftKey: true })).toBe(true);
  result.rerender(<Toaster protectedNotifications={[]} />);
  expect(document.body).toHaveFocus();
});

it("enters protected Undo with F6, returns with Shift+Tab, and delegates to native generic notices", async () => {
  const s = setup(); await confirm(s.user);
  await screen.findByRole("button", { name: "Undo" });
  const pageButton = screen.getByRole("button", { name: "ลบ" });
  act(() => pageButton.focus());
  await s.user.keyboard("{F6}");
  expect(screen.getByRole("region", { name: "รายการที่ Undo หรือ ตรวจข้อมูลล่าสุดได้" })).toHaveFocus();
  await s.user.keyboard("{F6}");
  await s.user.keyboard("{Shift>}{Tab}{/Shift}");
  expect(pageButton).toHaveFocus();
  act(() => toast.add({ id: "keyboard-generic", title: "Generic keyboard notice", timeout: 0 }));
  await s.user.keyboard("{F6}");
  expect(screen.getByRole("region", { name: "Notifications" })).toHaveFocus();
  await s.user.keyboard("{Shift>}{Tab}{/Shift}");
  expect(pageButton).toHaveFocus();
  act(() => toast.close("keyboard-generic"));
  await waitFor(() => expect(screen.queryByText("Generic keyboard notice")).not.toBeInTheDocument());
  await s.user.keyboard("{F6}");
  expect(screen.getByRole("region", { name: "รายการที่ Undo หรือ ตรวจข้อมูลล่าสุดได้" })).toHaveFocus();
  await s.user.keyboard("{Shift>}{Tab}{/Shift}");
  expect(pageButton).toHaveFocus();
  expect(s.restore).not.toHaveBeenCalled();
});

it("keeps six independent Undo capabilities reachable beside the native five generic notices", async () => {
  const ids = Array.from({ length: 6 }, (_, index) => `transaction-${index}`);
  const remove = vi.fn(async (id: string) => ({ ...deleted, undoToken: `capability-${id}` }));
  const restore = vi.fn(async () => ({ ...detail, id: ids[0], version: 3 }));
  const s = setup({ remove, restore }, <>{ids.map(id => <Trigger key={id} suffix={id} />)}</>);
  for (const id of ids) {
    await s.user.click(screen.getByRole("button", { name: `ลบ${id}` }));
    await s.user.click(screen.getByRole("button", { name: "ยืนยันลบ" }));
  }
  const pageButton = screen.getByRole("button", { name: `ลบ${ids[0]}` });
  act(() => pageButton.focus());
  act(() => {
    for (let index = 0; index < 6; index++) toast.add({ id: `generic-${index}`, title: `Notice ${index}`, timeout: 0 });
  });
  expect(pageButton).toHaveFocus();
  const genericRootsBeforeUndo = Array.from(document.querySelectorAll("[data-slot=toast]")).filter(root => /Notice \d/.test(root.textContent ?? ""));
  expect(genericRootsBeforeUndo).toHaveLength(6);
  expect(genericRootsBeforeUndo.filter(root => !root.hasAttribute("inert"))).toHaveLength(5);
  const undo = screen.getAllByRole("button", { name: "Undo" });
  expect(undo).toHaveLength(6);
  for (const button of undo) expect(button.closest("[inert]")).toBeNull();
  const newestGeneric = screen.getByText("Notice 5").closest("[data-slot=toast]");
  expect(newestGeneric).toBeInstanceOf(HTMLElement);
  if (!(newestGeneric instanceof HTMLElement)) throw new Error("Missing generic toast");
  act(() => newestGeneric.focus());
  await s.user.click(within(newestGeneric).getByRole("button", { name: "ปิดการแจ้งเตือน" }));
  await waitFor(() => expect(screen.queryByText("Notice 5")).not.toBeInTheDocument());
  expect(screen.getByText("Notice 0").closest("[inert]")).toBeNull();
  const oldest = document.getElementById(`undo-summary-${ids[0]}`)?.closest("[data-slot=toast]");
  const oldestUndo = oldest?.querySelector("button");
  expect(oldestUndo).toBeInstanceOf(HTMLButtonElement);
  act(() => oldestUndo?.focus());
  await s.user.keyboard("{Enter}");
  await waitFor(() => expect(restore).toHaveBeenCalledOnce());
  expect(restore.mock.calls[0]).toEqual([`capability-${ids[0]}`, expect.any(AbortSignal)]);
  expect(document.getElementById(`undo-summary-${ids[0]}`)).toBeNull();
  expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(5);
  expect(document.activeElement).toHaveAttribute("aria-describedby", `undo-summary-${ids[1]}`);
  const genericRoots = Array.from(document.querySelectorAll("[data-slot=toast]")).filter(root => /Notice \d/.test(root.textContent ?? ""));
  expect(genericRoots.filter(root => !root.hasAttribute("inert"))).toHaveLength(4);
  act(() => clearBrowserSessionState());
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("region", { name: "รายการที่ Undo หรือ ตรวจข้อมูลล่าสุดได้" }).querySelectorAll("[data-slot=toast]")).toHaveLength(0));
});

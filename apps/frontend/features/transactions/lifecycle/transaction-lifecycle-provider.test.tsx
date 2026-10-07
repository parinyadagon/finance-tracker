import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { StrictMode, type ReactNode } from "react";
import { toast } from "@/components/ui/toast";
import { ThemeProvider } from "@/providers/theme-provider";
import { APIError } from "@/lib/api/error";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { detail } from "@/features/transactions/edit/fixtures.test-support";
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
function Trigger({ suffix = "", returnTo }: { suffix?: string; returnTo?: string }) {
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

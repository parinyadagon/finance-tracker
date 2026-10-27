import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TransactionLifecycleProvider, useTransactionLifecycle } from "@/features/transactions/lifecycle/transaction-lifecycle-provider";
import { useTransactionViews } from "@/features/transactions/model/use-transaction-views";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { AccountsPageContent } from "@/features/accounts/accounts-page-content";
import { account } from "@/features/transactions/model/fixtures.test-support";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/transactions/api/revalidate", () => ({ invalidateTransactionViews: vi.fn() }));
function deferred() { let resolve!: (value: string) => void; const promise = new Promise<string>((yes) => { resolve = yes; }); return { resolve, promise }; }
type ProbeProps = { read: () => Promise<string>; initial?: string };
function Probe({ read, initial = "old balance" }: ProbeProps) {
  const lifecycle = useTransactionLifecycle();
  const { state, reload } = useTransactionViews({ initialViews: initial, read });
  return <><output>{state.kind === "ready" ? state.value : state.kind}</output>
    <button onClick={() => { void lifecycle?.confirmedChange().catch(() => {}); }}>change</button>
    <button onClick={() => { void reload().catch(() => {}); }}>read</button></>;
}
describe("admitted balances", () => {
  it("checks admission synchronously before rerender during loading, invalidation, supersession and reset", async () => {
    const first = deferred(), second = deferred();
    const read = vi.fn().mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    const { result } = renderHook(() => ({ witness: useTransactionViews({ initialViews: "initial", read }), lifecycle: useTransactionLifecycle() }), {
      wrapper: ({ children }) => <TransactionLifecycleProvider invalidate={async () => {}}>{children}</TransactionLifecycleProvider>,
    });
    expect(result.current.witness.getCurrent()).toBe("initial");
    let pending!: Promise<string | undefined>;
    act(() => { pending = result.current.witness.reload(); expect(result.current.witness.getCurrent()).toBeUndefined(); });
    act(() => { void result.current.lifecycle?.confirmedChange(); expect(result.current.witness.getCurrent()).toBeUndefined(); });
    await act(async () => {});
    await act(async () => first.resolve("superseded"));
    expect(await pending).toBeUndefined(); expect(result.current.witness.getCurrent()).toBeUndefined();
    await act(async () => second.resolve("current"));
    expect(result.current.witness.getCurrent()).toBe("current");
    act(() => { clearBrowserSessionState(); expect(result.current.witness.getCurrent()).toBeUndefined(); });
  });
  it("does not restamp a delayed account-save balance after a confirmed ledger change", async () => {
    let resolveSave!: (value: typeof account) => void;
    const update = vi.fn(() => new Promise<typeof account>((yes) => { resolveSave = yes; }));
    const read = vi.fn().mockResolvedValue({ asOf: "2026-09-29T00:00:00Z", accounts: [{ ...account, archived: false, balanceMinor: "9000" }] });
    render(<TransactionLifecycleProvider invalidate={async () => {}}><Probe read={async () => "probe"} />
      <AccountsPageContent initialManagement={{ asOf: "2026-09-29T00:00:00Z", accounts: [{ ...account, archived: false }] }} today="2026-09-29" read={read} update={update} /></TransactionLifecycleProvider>);
    fireEvent.click(screen.getByRole("button", { name: "แก้ไข เงินสด" }));
    fireEvent.change(screen.getByLabelText("ชื่อบัญชี"), { target: { value: "ชื่อใหม่" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    await act(async () => {});
    fireEvent.click(screen.getByText("change"));
    await act(async () => {});
    await act(async () => resolveSave({ ...account, name: "ชื่อใหม่", balanceMinor: "123456", version: 2 }));
    expect(screen.queryByText("฿1,234.56")).not.toBeInTheDocument();
    expect(screen.getByText("฿90.00")).toBeVisible();
  });
  it("hides balances during failed reads and rejects stale RSC and pre-change reads", async () => {
    const first = deferred(), second = deferred();
    const read = vi.fn().mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise).mockRejectedValue(new Error("read failed"));
    const wrap = (initial: string) => <TransactionLifecycleProvider invalidate={async () => {}}><Probe initial={initial} read={read} /></TransactionLifecycleProvider>;
    const result = render(wrap("old balance"));
    fireEvent.click(screen.getByText("read"));
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    fireEvent.click(screen.getByText("change"));
    await act(async () => {});
    await act(async () => first.resolve("late balance"));
    expect(screen.queryByText("late balance")).not.toBeInTheDocument();
    result.rerender(wrap("stale RSC balance"));
    await act(async () => second.resolve("new balance"));
    expect(screen.getByRole("status")).toHaveTextContent("new balance");
    fireEvent.click(screen.getByText("read"));
    await act(async () => {});
    expect(screen.getByRole("status")).toHaveTextContent("failed");
    expect(screen.queryByText("new balance")).not.toBeInTheDocument();
    act(() => clearBrowserSessionState());
    expect(screen.queryByText("old balance")).not.toBeInTheDocument();
  });
});

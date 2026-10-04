import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TransactionListContent } from "./transaction-list-content";
import { accountId, categoryId, expenseCategoryId, listOptions, listPage, sameNameCategoryOptions } from "./fixtures.test-support";
import { APIError } from "@/lib/api/error";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { selectValue } from "@/test/controls";

// Next's documented history integration is represented at this boundary; real
// App Router Back/Forward and reload are checked by the browser fixture.
vi.mock("next/navigation", () => ({ useSearchParams: () => {
  const query = useSyncExternalStore((notify) => { window.addEventListener("popstate", notify); return () => window.removeEventListener("popstate", notify); }, () => window.location.search);
  return new URLSearchParams(query);
} }));
function navigate(query: string) {
  window.history.pushState(null, "", `/transactions${query ? `?${query}` : ""}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
beforeEach(() => { window.history.replaceState(null, "", "/transactions?pageSize=1"); });

describe("Transaction list URL Container", () => {
  it("focuses results when a matching RSC snapshot completes a loading history read", () => {
    const readPage = vi.fn((_query: string, _signal?: AbortSignal) => {
      void _query; void _signal;
      return new Promise<ReturnType<typeof listPage>>(() => {});
    });
    const { rerender } = render(<TransactionListContent initial={{ query: "another" }} readPage={readPage} readOptions={async () => listOptions} />);
    expect(screen.getByText("กำลังโหลดรายการ…")).toBeVisible();
    rerender(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("server ใหม่"), options: listOptions }} readPage={readPage} />);
    expect(screen.getByRole("heading", { name: "ผลการค้นหา" })).toHaveFocus();
    expect(readPage.mock.calls[0][1]?.aborted).toBe(true);
  });
  it("updates a same-URL server snapshot without losing the draft or open filter", async () => {
    const user = userEvent.setup();
    const readPage = vi.fn();
    const { rerender } = render(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("เก่า"), options: listOptions }} readPage={readPage} />);
    const input = screen.getByLabelText("ค้นหาในหมายเหตุ");
    await user.type(input, "draft");
    await user.click(screen.getByLabelText("ประเภท", { exact: true }));
    expect(await screen.findByRole("option", { name: "รายรับ" })).toBeVisible();
    rerender(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("snapshot ใหม่"), options: listOptions }} readPage={readPage} />);
    expect(await screen.findByText("snapshot ใหม่")).toBeVisible();
    expect(input).toHaveValue("draft");
    await user.click(screen.getByRole("option", { name: "รายรับ" }));
    expect(screen.getByLabelText("ประเภท", { exact: true })).toHaveTextContent("รายรับ");
    expect(window.location.search).toBe("?pageSize=1");
    expect(readPage).not.toHaveBeenCalled();
  });
  it("ignores a late server snapshot for another URL and accepts a fresh matching snapshot", async () => {
    const user = userEvent.setup();
    const readPage = vi.fn().mockResolvedValue(listPage("browser ใหม่"));
    const { rerender } = render(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("เริ่มต้น"), options: listOptions }} readPage={readPage} readOptions={async () => listOptions} />);
    act(() => navigate("pageSize=1&search=new"));
    expect(await screen.findByText("browser ใหม่")).toBeVisible();
    const input = screen.getByLabelText("ค้นหาในหมายเหตุ");
    await user.clear(input); await user.type(input, "draft");
    rerender(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("server ผิด URL"), options: listOptions }} readPage={readPage} readOptions={async () => listOptions} />);
    expect(screen.queryByText("server ผิด URL")).not.toBeInTheDocument();
    expect(input).toHaveValue("draft");
    rerender(<TransactionListContent initial={{ query: "pageSize=1&search=new", page: listPage("server ใหม่"), options: listOptions }} readPage={readPage} />);
    expect(screen.getByText("server ใหม่")).toBeVisible();
    expect(input).toHaveValue("draft");
  });
  it("keeps the range draft local until Apply, supports independent bounds and commits both dates together", async () => {
    const query = "from=2026-09-28&page=2&pageSize=1&to=2026-09-30";
    window.history.replaceState(null, "", `/transactions?${query}`);
    const readPage = vi.fn().mockResolvedValue(listPage("ช่วงใหม่"));
    const user = userEvent.setup();
    render(<TransactionListContent initial={{ query, page: listPage("เริ่มต้น", 2), options: listOptions }} readPage={readPage} readOptions={async () => listOptions} navigate={navigate} />);
    const trigger = screen.getByRole("button", { name: "ช่วงวันที่" });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "ล้างวันสิ้นสุด" }));
    expect(trigger).toHaveTextContent("ตั้งแต่ 28 กันยายน 2026");
    await user.click(screen.getByRole("button", { name: "ล้างวันเริ่มต้น" }));
    expect(trigger).toHaveTextContent("เลือกช่วงวันที่");
    await user.click(screen.getByRole("button", { name: "28 กันยายน 2026" }));
    await user.click(screen.getByRole("button", { name: "30 กันยายน 2026" }));
    await user.click(screen.getByRole("button", { name: "เสร็จสิ้น" }));
    expect(trigger).toHaveTextContent("28 กันยายน 2026 – 30 กันยายน 2026");
    expect(window.location.search).toBe(`?${query}`);
    expect(readPage).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
    expect(await screen.findByText("ช่วงใหม่")).toBeVisible();
    const sent = new URLSearchParams(readPage.mock.calls[0][0]);
    expect(sent.get("from")).toBe("2026-09-28"); expect(sent.get("to")).toBe("2026-09-30");
    expect(sent.get("page")).toBeNull();
    expect(window.location.search).toBe("?from=2026-09-28&pageSize=1&to=2026-09-30");
  }, 15_000);
  it("sends the expense category ID from a same-name option to both URL and API query", async () => {
    const page = listPage("เลือกหมวดรายจ่าย");
    page.items[0] = { ...page.items[0], type: "expense", sourceAccountId: accountId, sourceAccountName: "เงินสดเดิม",
      destinationAccountId: null, destinationAccountName: null, categoryId: expenseCategoryId, categoryName: "อื่น ๆ" };
    const readPage = vi.fn().mockResolvedValue(page);
    const readOptions = vi.fn().mockResolvedValue(sameNameCategoryOptions);
    const user = userEvent.setup();
    render(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("เริ่มต้น"), options: sameNameCategoryOptions }} readPage={readPage} readOptions={readOptions} navigate={navigate} />);
    await selectValue(user, screen.getByLabelText("ประเภท"), "expense");
    // Type and category remain independent filters; both category types stay available.
    await user.click(screen.getByLabelText("หมวดหมู่"));
    expect(screen.getByRole("option", { name: "อื่น ๆ — รายรับ" })).toHaveAttribute("data-value", categoryId);
    await user.click(screen.getByRole("option", { name: "อื่น ๆ — รายจ่าย" }));
    await user.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
    expect(await screen.findByText("เลือกหมวดรายจ่าย")).toBeVisible();
    expect(readPage).toHaveBeenCalledOnce();
    const sent = new URLSearchParams(readPage.mock.calls[0][0]);
    const url = new URLSearchParams(window.location.search);
    for (const query of [sent, url]) {
      expect(query.get("categoryId")).toBe(expenseCategoryId);
      expect(query.get("type")).toBe("expense");
    }
    expect(screen.getByLabelText("หมวดหมู่")).toHaveTextContent("อื่น ๆ — รายจ่าย");
  });
  it("shows the initial read and navigates filters and pages using a single URL query", async () => {
    const readPage = vi.fn(async (query: string) => listPage("หน้าที่โหลด", Number(new URLSearchParams(query).get("page") ?? 1)));
    const readOptions = vi.fn().mockResolvedValue(listOptions);
    const user = userEvent.setup();
    render(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("เริ่มต้น"), options: listOptions }} readPage={readPage} readOptions={readOptions} navigate={navigate} />);
    expect(screen.getByText("เริ่มต้น")).toBeVisible();
    expect(readPage).not.toHaveBeenCalled();
    await user.click(screen.getByLabelText("บัญชี"));
    expect(await screen.findByRole("option", { name: "เงินสดเดิม (เก็บถาวร)" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "หน้าถัดไป" }));
    await screen.findByText("หน้าที่โหลด");
    expect(new URLSearchParams(window.location.search).get("page")).toBe("2");
    await user.type(screen.getByLabelText("ค้นหาในหมายเหตุ"), "ค่าอาหาร %");
    await selectValue(user, screen.getByLabelText("ประเภท"), "expense");
    await selectValue(user, screen.getByLabelText("บัญชี"), accountId);
    await selectValue(user, screen.getByLabelText("หมวดหมู่"), categoryId);
    await selectValue(user, screen.getByLabelText("เรียงลำดับ"), "amount-desc");
    await user.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
    await waitFor(() => expect(readPage).toHaveBeenCalledTimes(2));
    const sent = new URLSearchParams(readPage.mock.calls[1][0]);
    expect(sent.get("search")).toBe("ค่าอาหาร %");
    expect(sent.get("page")).toBeNull();
    expect(sent.get("type")).toBe("expense");
    expect(sent.get("sort")).toBe("amount-desc");
    expect(sent.get("accountId")).toBe(accountId);
    expect(sent.get("categoryId")).toBe(categoryId);
    act(() => navigate("pageSize=1&page=2&search=เก่า"));
    await waitFor(() => expect(screen.getByLabelText("ค้นหาในหมายเหตุ")).toHaveValue("เก่า"));
    expect(readPage).toHaveBeenLastCalledWith("page=2&pageSize=1&search=%E0%B9%80%E0%B8%81%E0%B9%88%E0%B8%B2", expect.any(AbortSignal));
  }, 15_000);
  it("hides old rows during navigation and ignores a late response even if the reader ignores abort", async () => {
    let finishOld!: (page: ReturnType<typeof listPage>) => void;
    let finishNew!: (page: ReturnType<typeof listPage>) => void;
    const readPage = vi.fn((query: string, _signal?: AbortSignal) => new Promise<ReturnType<typeof listPage>>((resolve) => {
      void _signal;
      if (new URLSearchParams(query).get("search") === "เก่า") finishOld = resolve;
      else finishNew = resolve;
    }));
    render(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("เริ่มต้น"), options: listOptions }} readPage={readPage} readOptions={async () => listOptions} navigate={navigate} />);
    act(() => navigate("pageSize=1&search=เก่า"));
    expect(screen.queryByText("เริ่มต้น")).not.toBeInTheDocument();
    expect(screen.getByText("กำลังโหลดรายการ…")).toBeVisible();
    const oldSignal = readPage.mock.calls[0][1];
    act(() => navigate("pageSize=1&search=ใหม่"));
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => finishNew(listPage("ข้อมูลใหม่")));
    expect(screen.getByText("ข้อมูลใหม่")).toBeVisible();
    await act(async () => finishOld(listPage("ข้อมูลเก่า")));
    expect(screen.queryByText("ข้อมูลเก่า")).not.toBeInTheDocument();
    expect(screen.getByLabelText("ค้นหาในหมายเหตุ")).toHaveValue("ใหม่");
    act(() => navigate("pageSize=1"));
    expect(readPage).toHaveBeenCalledTimes(3);
    expect(screen.queryByText("เริ่มต้น")).not.toBeInTheDocument();
  });
  it("retains URL and safe request ID on failure, retries the same query and rejects mismatched pages", async () => {
    const query = "pageSize=1&search=เดิม";
    window.history.replaceState(null, "", `/transactions?${query}`);
    const user = userEvent.setup();
    const readPage = vi.fn().mockRejectedValueOnce(APIError.http(422, "VALIDATION_ERROR", { search: ["private raw detail"] }, "safe-list"))
      .mockResolvedValueOnce(listPage("ผิดหน้า", 2)).mockResolvedValueOnce(listPage("ลองใหม่สำเร็จ"));
    render(<TransactionListContent initial={{ query: "different" }} readPage={readPage} readOptions={async () => listOptions} navigate={navigate} />);
    expect(await screen.findByText(/Request ID: safe-list/)).toBeVisible();
    expect(screen.queryByText("private raw detail")).not.toBeInTheDocument();
    expect(screen.getByLabelText("ค้นหาในหมายเหตุ")).toHaveValue("เดิม");
    const before = window.location.search;
    await user.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    await screen.findByRole("button", { name: "ลองอีกครั้ง" });
    expect(screen.queryByText("ผิดหน้า")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(await screen.findByText("ลองใหม่สำเร็จ")).toBeVisible();
    expect(window.location.search).toBe(before);
    expect(new Set(readPage.mock.calls.map(([query]) => query)).size).toBe(1);
  });
  it("clears rows and filter options on session reset and cannot restore them from a late read or history", async () => {
    let finish!: (page: ReturnType<typeof listPage>) => void;
    const readPage = vi.fn(() => new Promise<ReturnType<typeof listPage>>((resolve) => { finish = resolve; }));
    render(<TransactionListContent initial={{ query: "pageSize=1", page: listPage("ข้อมูลส่วนตัว"), options: listOptions }} readPage={readPage} readOptions={async () => listOptions} navigate={navigate} />);
    expect(screen.getByText("ข้อมูลส่วนตัว")).toBeVisible();
    act(() => navigate("pageSize=1&search=รอ"));
    act(() => clearBrowserSessionState());
    expect(screen.queryByLabelText("บัญชี")).not.toBeInTheDocument();
    await act(async () => finish(listPage("ข้อมูลหลังหมดเซสชัน")));
    act(() => navigate("pageSize=1"));
    expect(screen.queryByText("ข้อมูลหลังหมดเซสชัน")).not.toBeInTheDocument();
    expect(screen.queryByText("ข้อมูลส่วนตัว")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("เซสชันสิ้นสุดแล้ว");
    expect(readPage).toHaveBeenCalledOnce();
  });
  it("lets an invalid URL be corrected without a read, and gives an empty page a safe first-page action", async () => {
    window.history.replaceState(null, "", "/transactions?page=0&pageSize=1&search=เดิม");
    const readPage = vi.fn().mockResolvedValue(listPage("แก้ query แล้ว"));
    const user = userEvent.setup();
    const { unmount } = render(<TransactionListContent initial={{ query: "different" }} readPage={readPage} readOptions={async () => listOptions} navigate={navigate} />);
    expect(screen.getByText(/ตัวกรองใน URL ไม่ถูกต้อง/)).toBeVisible();
    expect(readPage).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
    expect(await screen.findByText("แก้ query แล้ว")).toBeVisible();
    expect(new URLSearchParams(window.location.search).get("page")).toBeNull();
    unmount();
    window.history.replaceState(null, "", "/transactions?page=3&pageSize=1");
    render(<TransactionListContent initial={{ query: "page=3&pageSize=1", page: { ...listPage("empty", 3), items: [], hasNextPage: false }, options: listOptions }} readPage={readPage} readOptions={async () => listOptions} navigate={navigate} />);
    expect(screen.getByText("หน้านี้ไม่มีรายการ")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "กลับหน้าแรก" }));
    expect(await screen.findByText("แก้ query แล้ว")).toBeVisible();
    expect(new URLSearchParams(window.location.search).get("page")).toBeNull();
  });
});

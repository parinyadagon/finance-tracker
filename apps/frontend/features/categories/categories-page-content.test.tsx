import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { APIError } from "@/lib/api/error";
import { isManagedCategory } from "@/lib/api/category";
import { TransactionLifecycleProvider } from "@/features/transactions/server";
import { CategoriesPageContent } from "./categories-page-content";
import type { CategoriesWorkspaceArgs } from "./use-categories-workspace";
import type { ManagedCategory } from "./model";
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const first = { id: "one", type: "income", name: "หมวดแรก", color: "#0891B2", icon: "gift", version: 1, archived: false, systemDefault: false, hasBeenUsed: false };
const other = { ...first, id: "other", name: "อื่น ๆ", systemDefault: true };
function setup(props: Partial<CategoriesWorkspaceArgs> = {}, categories: ManagedCategory[] = [first, other]) {
  const read = props.read ?? vi.fn().mockResolvedValue({ categories });
  return { ...render(<CategoriesPageContent initialManagement={{ categories }} {...props} read={read} />), read, user: userEvent.setup() };
}
async function edit(user: ReturnType<typeof userEvent.setup>, name = first.name, draft = "draft ใหม่") {
  await user.click(screen.getByRole("button", { name: `แก้ไข ${name}` }));
  await user.clear(screen.getByLabelText("ชื่อหมวด")); await user.type(screen.getByLabelText("ชื่อหมวด"), draft);
}
type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject };
}
describe("Category workspace behavior", () => {
  it.each([["color", "__proto__", "สีเดิม"], ["color", "constructor", "สีเดิม"], ["icon", "__proto__", "ไอคอนเดิม"], ["icon", "constructor", "ไอคอนเดิม"]])("renders valid legacy %s=%s with a safe label", (field, value, label) => {
    const legacy = { ...first, [field]: value }; expect(isManagedCategory(legacy)).toBe(true); setup({}, [legacy]);
    expect(screen.getByText(new RegExp(label))).toBeVisible(); expect(screen.getByRole("button", { name: `แก้ไข ${first.name}` })).toBeEnabled();
  });
  it("projects type/group from one management snapshot and keeps same-name IDs distinct", async () => {
    const expense = { ...first, id: "expense", type: "expense" };
    const archived = { ...first, id: "archived", name: "เก่า", archived: true };
    const { user } = setup({}, [first, expense, archived]);
    expect(screen.getAllByRole("heading", { name: first.name })).toHaveLength(1);
    await user.click(screen.getByRole("tab", { name: "รายจ่าย" }));
    await user.click(screen.getByRole("button", { name: `แก้ไข ${first.name}` }));
    expect(screen.getByRole("dialog")).toHaveTextContent("หมวดรายจ่าย");
    await user.click(screen.getByRole("button", { name: "ปิด" }));
    await user.click(screen.getByRole("tab", { name: "เก็บไว้" })); expect(screen.getByText("ยังไม่มีหมวดในกลุ่มนี้")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "รายรับ" })); expect(screen.getByRole("heading", { name: "เก่า" })).toBeVisible();
  });
  it("validates blank input, creates normalized metadata, then shows authoritative read", async () => {
    const saved = { ...first, id: "new", name: "é" };
    const create = vi.fn().mockResolvedValue(saved), read = vi.fn().mockResolvedValue({ categories: [saved] });
    const { user } = setup({ create, read }, []);
    await user.click(screen.getByRole("button", { name: "เพิ่มหมวดใหม่" }));
    await user.click(screen.getByRole("button", { name: "เพิ่มหมวด" }));
    expect(await screen.findByText("ชื่อหมวดต้องมี 1–50 ตัวอักษร")).toBeVisible(); expect(create).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("ชื่อหมวด"), "\u0085e\u0301\u0085");
    await user.click(screen.getByRole("button", { name: "เพิ่มหมวด" }));
    await waitFor(() => expect(create).toHaveBeenCalledExactlyOnceWith({ name: "é", type: "income", color: "#0891B2", icon: "badge-dollar-sign" }));
    expect(await screen.findByRole("heading", { name: "é" })).toBeVisible(); expect(read).toHaveBeenCalledOnce();
  });
  it("protects only Other, allows its appearance, and keeps ordinary seeded lifecycle actions", async () => {
    const update = vi.fn().mockResolvedValue({ ...other, version: 2 }); const { user } = setup({ update });
    expect(screen.queryByRole("button", { name: "เก็บหมวด อื่น ๆ" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ลบถาวร อื่น ๆ" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: `เก็บหมวด ${first.name}` })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "แก้ไข อื่น ๆ" }));
    expect(screen.getByLabelText("ชื่อหมวด")).toHaveAttribute("readonly"); expect(screen.getByLabelText("สีหมวด")).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" })); await waitFor(() => expect(update).toHaveBeenCalledWith(other, { name: "อื่น ๆ", color: other.color, icon: other.icon }));
  });
  it("keeps Unicode duplicate 422 draft and focuses its field", async () => {
    const create = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { name: ["duplicate"] })); const { user } = setup({ create });
    await user.click(screen.getByRole("button", { name: "เพิ่มหมวดใหม่" })); await user.type(screen.getByLabelText("ชื่อหมวด"), "STRASSE");
    await user.click(screen.getByRole("button", { name: "เพิ่มหมวด" }));
    expect(await screen.findByText("ชื่อหมวดนี้ถูกใช้แล้วในประเภทเดียวกัน")).toBeVisible();
    expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue("STRASSE"); await waitFor(() => expect(screen.getByLabelText("ชื่อหมวด")).toHaveFocus());
  });
  it("retains legacy appearance until user selects supported values", async () => {
    const update = vi.fn(); const { user } = setup({ update }, [{ ...first, icon: "legacy", color: "legacy" }]); await edit(user);
    expect(screen.getByText(/ไม่มีการแทนค่าให้อัตโนมัติ/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    expect(await screen.findByText("กรุณาเลือกสีที่ระบบรองรับ")).toBeVisible(); expect(update).not.toHaveBeenCalled();
  });
  it("requires confirmation and never optimistically removes rejected or pending Delete", async () => {
    const pending = deferred<void>(); const remove = vi.fn(() => pending.promise); const { user } = setup({ remove });
    await user.click(screen.getByRole("button", { name: `ลบถาวร ${first.name}` })); expect(remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "ยืนยันลบหมวดถาวร" })); await waitFor(() => expect(remove).toHaveBeenCalledWith(first));
    expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeDisabled();
    await act(async () => pending.reject(APIError.http(422, "VALIDATION_ERROR", { categoryId: ["used"] })));
    expect(await screen.findByText(/หมวดมีประวัติหรือข้อมูลอ้างอิง จึงลบถาวรไม่ได้/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "ยกเลิก" })); expect(screen.getByRole("heading", { name: first.name })).toBeVisible();
  });
  it("unarchive collision offers archived rename then requires another explicit lifecycle intent", async () => {
    const archived = { ...first, archived: true }; const unarchive = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { name: ["duplicate"] }));
    const { user } = setup({ unarchive }, [archived]); await user.click(screen.getByRole("tab", { name: "เก็บไว้" }));
    await user.click(screen.getByRole("button", { name: `นำกลับมาใช้งาน ${first.name}` })); await user.click(screen.getByRole("button", { name: "ยืนยันนำหมวดกลับมาใช้งาน" }));
    await user.click(await screen.findByRole("button", { name: "เปลี่ยนชื่อหมวดที่เก็บไว้" }));
    expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue(first.name); expect(screen.getByRole("dialog")).toHaveTextContent("เก็บไว้"); expect(unarchive).toHaveBeenCalledOnce();
  });
  it("separates conflict read, keep-draft adoption and explicit new submit", async () => {
    const latest = { ...first, name: "จากอีกเครื่อง", version: 2 }; const update = vi.fn().mockRejectedValueOnce(APIError.http(409, "RESOURCE_CONFLICT")).mockResolvedValue({ ...latest, name: "draft ใหม่", version: 3 });
    const read = vi.fn().mockResolvedValue({ categories: [latest] }); const { user } = setup({ update, read }); await edit(user);
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" }));
    expect(await screen.findByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible(); expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue("draft ใหม่");
    await user.click(screen.getByRole("button", { name: "อ่านข้อมูลล่าสุด" }));
    await screen.findByText(/จากอีกเครื่อง · ใช้งาน · เวอร์ชัน 2/); expect(update).toHaveBeenCalledOnce(); expect(screen.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "ใช้เวอร์ชันล่าสุดและคงค่าที่กรอก" }));
    expect(update).toHaveBeenCalledOnce(); expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue("draft ใหม่");
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" })); await waitFor(() => expect(update).toHaveBeenLastCalledWith(latest, { name: "draft ใหม่", color: first.color, icon: first.icon }));
  });
  it("requires explicit discard before replacing draft with observed latest", async () => {
    const update = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT")); const latest = { ...first, name: "latest", version: 2 };
    const { user } = setup({ update, read: vi.fn().mockResolvedValue({ categories: [latest] }) }); await edit(user);
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" })); await user.click(await screen.findByRole("button", { name: "อ่านข้อมูลล่าสุด" }));
    await user.click(await screen.findByRole("button", { name: "แทนค่าฟอร์มด้วยข้อมูลล่าสุด" })); expect(screen.getByRole("alertdialog")).toHaveAccessibleName("ทิ้งข้อมูลที่กรอกไว้?");
    await user.click(screen.getByRole("button", { name: "กรอกต่อ" })); expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue("draft ใหม่");
    await user.click(screen.getByRole("button", { name: "แทนค่าฟอร์มด้วยข้อมูลล่าสุด" })); await user.click(screen.getByRole("button", { name: "ทิ้งข้อมูล" }));
    expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue("latest"); expect(update).toHaveBeenCalledOnce();
  });
  it.each([APIError.network(), APIError.protocol(201), APIError.http(503, "SERVICE_UNAVAILABLE")])("unknown create needs read then deliberate new-command choice, never automatic replay %j", async (error) => {
    const create = vi.fn().mockRejectedValue(error), read = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValue({ categories: [first] });
    const { user } = setup({ create, read }); await user.click(screen.getByRole("button", { name: "เพิ่มหมวดใหม่" })); await user.type(screen.getByLabelText("ชื่อหมวด"), first.name);
    await user.click(screen.getByRole("button", { name: "เพิ่มหมวด" })); await screen.findByText(/ยังยืนยันผลคำขอไม่ได้/);
    await user.click(screen.getByRole("button", { name: "อ่านข้อมูลล่าสุด" })); await waitFor(() => expect(read).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole("button", { name: "อ่านข้อมูลล่าสุด" })).toBeEnabled()); await user.click(screen.getByRole("button", { name: "อ่านข้อมูลล่าสุด" }));
    await user.click(await screen.findByRole("button", { name: "ตัดสินใจเริ่มคำขอสร้างใหม่" })); expect(create).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue(first.name); expect(screen.getByRole("button", { name: "เพิ่มหมวด" })).toBeEnabled();
  });
  it("unknown Delete absence is an observation, never a receipt or replay", async () => {
    const remove = vi.fn().mockRejectedValue(APIError.network()); const { user } = setup({ remove, read: vi.fn().mockResolvedValue({ categories: [] }) });
    await user.click(screen.getByRole("button", { name: `ลบถาวร ${first.name}` })); await user.click(screen.getByRole("button", { name: "ยืนยันลบหมวดถาวร" }));
    await user.click(await screen.findByRole("button", { name: "อ่านข้อมูลล่าสุด" })); await user.click(await screen.findByRole("button", { name: "รับทราบข้อมูลล่าสุด" }));
    expect(await screen.findByText(/ผลนี้ไม่พิสูจน์ว่าคำขอก่อนหน้าลบสำเร็จ/)).toBeVisible(); expect(remove).toHaveBeenCalledOnce();
  });
  it("locks synchronous duplicate Enter/click and closing while pending", async () => {
    const pending = deferred<ManagedCategory>(); const update = vi.fn(() => pending.promise); const { user } = setup({ update }); await edit(user);
    const submit = screen.getByRole("button", { name: "บันทึกการแก้ไข" }); const form = submit.closest("form")!;
    act(() => { fireEvent.submit(form); fireEvent.submit(form); fireEvent.click(submit); }); await waitFor(() => expect(update).toHaveBeenCalledOnce());
    await user.keyboard("{Escape}"); expect(screen.getByRole("dialog")).toBeVisible(); expect(screen.getByLabelText("ชื่อหมวด")).toBeDisabled();
    await act(async () => pending.resolve({ ...first, version: 2 })); await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("dirty close asks before discard, cancel retains fields, then restores trigger focus", async () => {
    const { user } = setup(); const trigger = screen.getByRole("button", { name: `แก้ไข ${first.name}` }); await edit(user);
    await user.keyboard("{Escape}"); const dialog = screen.getByRole("alertdialog"); await waitFor(() => expect(within(dialog).getByRole("button", { name: "กรอกต่อ" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "กรอกต่อ" })); expect(screen.getByLabelText("ชื่อหมวด")).toHaveValue("draft ใหม่");
    await user.click(screen.getByRole("button", { name: "ปิด" })); await user.click(screen.getByRole("button", { name: "ทิ้งข้อมูล" }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });
  it("read-only retry hides stale rows and accepts only latest response", async () => {
    const old = deferred<CategoryManagement>(), fresh = deferred<CategoryManagement>();
    const read = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise); const { user } = setup({ read });
    await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" })); expect(screen.queryByRole("heading", { name: first.name })).not.toBeInTheDocument();
    await act(async () => old.reject(APIError.network())); await screen.findByText(/โหลดหมวดไม่ได้/);
    await user.click(screen.getByRole("button", { name: "ตรวจรายการล่าสุด" })); await act(async () => fresh.resolve({ categories: [{ ...first, name: "fresh" }] }));
    expect(await screen.findByRole("heading", { name: "fresh" })).toBeVisible();
  });
  it.each([false, true])("late known write after unmount invalidates only same session, reset=%s", async (reset) => {
    const pending = deferred<ManagedCategory>(), update = vi.fn(() => pending.promise), invalidate = vi.fn().mockResolvedValue(undefined), read = vi.fn().mockResolvedValue({ categories: [first] });
    const result = render(<TransactionLifecycleProvider invalidate={invalidate}><CategoriesPageContent initialManagement={{ categories: [first] }} update={update} read={read} /></TransactionLifecycleProvider>);
    const user = userEvent.setup(); await edit(user); await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" })); await waitFor(() => expect(update).toHaveBeenCalledOnce());
    result.rerender(<TransactionLifecycleProvider invalidate={invalidate}><p>another route</p></TransactionLifecycleProvider>);
    if (reset) act(() => clearBrowserSessionState());
    await act(async () => pending.resolve({ ...first, version: 2 })); expect(invalidate).toHaveBeenCalledTimes(reset ? 0 : 1);
  });
  it("session reset clears draft and ignores both late mutation and management reads", async () => {
    const pending = deferred<ManagedCategory>(); const update = vi.fn(() => pending.promise), read = vi.fn(); const { user } = setup({ update, read }); await edit(user);
    await user.click(screen.getByRole("button", { name: "บันทึกการแก้ไข" })); await waitFor(() => expect(update).toHaveBeenCalledOnce()); act(() => clearBrowserSessionState());
    await act(async () => pending.resolve({ ...first, version: 2 })); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(screen.queryByRole("heading", { name: first.name })).not.toBeInTheDocument(); expect(read).not.toHaveBeenCalled();
  });
});
type CategoryManagement = CategoriesWorkspaceArgs["initialManagement"];

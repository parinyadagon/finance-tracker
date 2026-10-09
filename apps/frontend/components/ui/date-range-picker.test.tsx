import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateRangePicker, type CivilDateRange } from "./date-range-picker";
import { dateDisplay, parseDateValue } from "./date-value";

type RangeFormProps = { initial: CivilDateRange; disabled?: boolean };

function RangeForm({ initial, disabled = false }: RangeFormProps) {
  const [value, setValue] = useState(initial);
  return <><DateRangePicker aria-label="ช่วงวันที่" value={value} onChange={setValue} disabled={disabled} />
    <output aria-label="draft">{JSON.stringify(value)}</output><button>outside</button></>;
}
afterEach(() => vi.unstubAllGlobals());
describe("civil date range picker", () => {
  it.each([
    [{ from: "2026-09-28", to: "" }, "ตั้งแต่ 28 กันยายน 2026"],
    [{ from: "", to: "2026-09-30" }, "ถึง 30 กันยายน 2026"],
    [{ from: "2024-02-29", to: "2024-02-29" }, "29 กุมภาพันธ์ 2024"],
    [{ from: "2026-12-31", to: "2027-01-03" }, "31 ธันวาคม 2026 – 3 มกราคม 2027"],
    [{ from: "invalid", to: "2026-09-30" }, "ตรวจสอบช่วงวันที่"],
    [{ from: "2026-09-30", to: "2026-09-28" }, "ตรวจสอบช่วงวันที่"],
  ])("preserves and displays controlled bounds without writing on mount: %j", (value, label) => {
    const onChange = vi.fn();
    render(<DateRangePicker aria-label="ช่วงวันที่" value={value} onChange={onChange} />);
    expect(screen.getByLabelText("ช่วงวันที่")).toHaveTextContent(label);
    expect(onChange).not.toHaveBeenCalled();
  });
  it("clears either bound and the whole range without filling a missing date", async () => {
    const user = userEvent.setup();
    render(<RangeForm initial={{ from: "2026-09-28", to: "2026-09-30" }} />);
    await user.click(screen.getByLabelText("ช่วงวันที่"));
    const popup = within(screen.getByRole("dialog"));
    await user.click(popup.getByRole("button", { name: "ล้างวันเริ่มต้น" }));
    expect(screen.getByLabelText("draft")).toHaveTextContent('{"from":"","to":"2026-09-30"}');
    expect(screen.getByLabelText("ช่วงวันที่")).toHaveTextContent("ถึง 30 กันยายน 2026");
    await user.click(popup.getByRole("button", { name: "ล้างช่วงวันที่" }));
    expect(screen.getByLabelText("draft")).toHaveTextContent('{"from":"","to":""}');
    expect(popup.getByRole("button", { name: "ล้างวันสิ้นสุด" })).toBeDisabled();
  });
  it("anchors an end-only range and sorts a newly chosen earlier bound", async () => {
    const user = userEvent.setup(); render(<RangeForm initial={{ from: "", to: "2026-09-30" }} />);
    await user.click(screen.getByLabelText("ช่วงวันที่"));
    await user.click(screen.getByRole("button", { name: "28 กันยายน 2026" }));
    expect(screen.getByLabelText("draft")).toHaveTextContent('{"from":"2026-09-28","to":"2026-09-30"}');
    expect(screen.getByRole("dialog")).toBeVisible();
  });
  it("allows a single day, then extends across a month without closing the popup", async () => {
    const user = userEvent.setup(); render(<RangeForm initial={{ from: "2024-02-29", to: "" }} />);
    await user.click(screen.getByLabelText("ช่วงวันที่"));
    await user.keyboard("{Enter}");
    expect(screen.getByLabelText("draft")).toHaveTextContent('{"from":"2024-02-29","to":"2024-02-29"}');
    await user.click(screen.getByRole("button", { name: "เดือนถัดไป" }));
    await user.click(screen.getByRole("button", { name: "1 มีนาคม 2024" }));
    expect(screen.getByLabelText("draft")).toHaveTextContent('{"from":"2024-02-29","to":"2024-03-01"}');
    expect(screen.getByRole("dialog")).toBeVisible();
  });
  it.each(["เสร็จสิ้น", "Escape", "outside"])("closes via %s and returns keyboard focus appropriately", async (action) => {
    const user = userEvent.setup(); render(<RangeForm initial={{ from: "2024-02-29", to: "" }} />);
    const trigger = screen.getByLabelText("ช่วงวันที่");
    await user.click(trigger);
    await waitFor(() => expect(screen.getByRole("button", { name: dateDisplay.format(parseDateValue("2024-02-29")!) })).toHaveFocus());
    if (action === "Escape") await user.keyboard("{Escape}");
    else await user.click(screen.getByRole("button", { name: action }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    if (action !== "outside") await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.getByLabelText("draft")).toHaveTextContent('{"from":"2024-02-29","to":""}');
  });
  it("renders two months at the desktop media boundary", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const user = userEvent.setup(); render(<RangeForm initial={{ from: "2026-12-31", to: "2027-01-03" }} />);
    await user.click(screen.getByLabelText("ช่วงวันที่"));
    expect(screen.getAllByRole("grid")).toHaveLength(2);
    expect(screen.getByRole("grid", { name: "มกราคม 2027" })).toBeVisible();
  });
  it("extends a reversed selection across the year boundary without timezone conversion", async () => {
    const user = userEvent.setup(); render(<RangeForm initial={{ from: "2027-01-03", to: "" }} />);
    await user.click(screen.getByLabelText("ช่วงวันที่"));
    await user.click(screen.getByRole("button", { name: "เดือนก่อน" }));
    await user.click(screen.getByRole("button", { name: "31 ธันวาคม 2026" }));
    expect(screen.getByLabelText("draft")).toHaveTextContent('{"from":"2026-12-31","to":"2027-01-03"}');
  });
});

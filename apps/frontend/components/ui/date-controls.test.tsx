import { createRef, useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DatePicker } from "./date-picker";
import { DateTimePicker } from "./date-time-picker";
import { OptionSelect } from "./option-select";
import { joinDateTime, parseDateValue, splitDateTime, toDateValue } from "./date-value";
import { selectDate, selectValue, selectTime } from "@/test/controls";

function DateForm({ initial = "2024-02-28T10:20:31" }) {
  const [value, setValue] = useState(initial);
  return <><DateTimePicker id="occurred" value={value} onChange={setValue} /><output aria-label="draft">{value}</output>
    <button onClick={() => setValue(initial)}>reset</button></>;
}

type FocusHandle = { focus: () => void };

describe("calendar-only date and time controls", () => {
  it("selects leap day, preserves seconds, and changes time without changing the date", async () => {
    const user = userEvent.setup(); render(<DateForm />);
    expect(document.querySelector('input[type="date"], input[type="datetime-local"]')).toBeNull();
    await selectDate(user, screen.getByLabelText("วันที่ (Asia/Bangkok)"), "2024-02-29");
    expect(screen.getByLabelText("draft")).toHaveTextContent("2024-02-29T10:20:31");
    const time = screen.getByLabelText("เวลา (Asia/Bangkok)");
    await selectTime(user, time, "11:12:31");
    expect(screen.getByLabelText("draft")).toHaveTextContent("2024-02-29T11:12:31");
    await user.click(screen.getByRole("button", { name: "reset" }));
    expect(time).toHaveValue("10:20:31");
    expect(screen.getByLabelText("วันที่ (Asia/Bangkok)")).toHaveTextContent("28 กุมภาพันธ์ 2024");
  });
  it("clears each part independently without filling missing values", async () => {
    const user = userEvent.setup(); render(<DateForm />);
    await user.click(screen.getByRole("button", { name: "ล้างวันที่ธุรกรรม" }));
    expect(screen.getByLabelText("draft")).toHaveTextContent("T10:20:31");
    expect(screen.getByLabelText("วันที่ (Asia/Bangkok)")).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "ล้างเวลาธุรกรรม" }));
    expect(screen.getByLabelText("draft")).toBeEmptyDOMElement();
    await user.click(screen.getByRole("button", { name: "reset" }));
    await user.click(screen.getByRole("button", { name: "ล้างเวลาธุรกรรม" }));
    expect(screen.getByLabelText("draft")).toHaveTextContent("2024-02-28T");
  });
  it("navigates months with Gregorian captions and selects the same date without clearing", async () => {
    const user = userEvent.setup(); render(<DateForm />);
    await selectDate(user, screen.getByLabelText("วันที่ (Asia/Bangkok)"), "2024-03-01");
    expect(screen.getByLabelText("draft")).toHaveTextContent("2024-03-01T10:20:31");
    await selectDate(user, screen.getByLabelText("วันที่ (Asia/Bangkok)"), "2024-03-01");
    expect(screen.getByLabelText("draft")).toHaveTextContent("2024-03-01T10:20:31");
  });
  it.each([
    ["2026-10-03", "2026-09-30"], ["2026-09-30", "2026-10-03"],
    ["2027-01-03", "2026-12-31"], ["2026-12-31", "2027-01-03"],
    ["2024-03-03", "2024-02-29"],
  ])("selects across calendar month boundaries: %s → %s", async (initial, target) => {
    const user = userEvent.setup();
    render(<DateForm initial={`${initial}T10:20:31`} />);
    const trigger = screen.getByLabelText("วันที่ (Asia/Bangkok)");
    await selectDate(user, trigger, target);
    expect(screen.getByLabelText("draft")).toHaveTextContent(`${target}T10:20:31`);
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("ignores date buttons outside the open Calendar when navigating", async () => {
    const user = userEvent.setup();
    render(<><button data-day="1900-01-01">unrelated date</button><DateForm initial="2026-09-30T10:20:31" /></>);
    await selectDate(user, screen.getByLabelText("วันที่ (Asia/Bangkok)"), "2026-10-03");
    expect(screen.getByLabelText("draft")).toHaveTextContent("2026-10-03T10:20:31");
  });
  it("supports calendar keyboard movement and Escape focus return", async () => {
    const user = userEvent.setup(); render(<DateForm />);
    const trigger = screen.getByLabelText("วันที่ (Asia/Bangkok)");
    await user.click(trigger);
    await waitFor(() => expect(screen.getByRole("button", { name: "28 กุมภาพันธ์ 2024" })).toHaveFocus());
    await user.keyboard("{ArrowRight}{Enter}");
    expect(screen.getByLabelText("draft")).toHaveTextContent("2024-02-29T10:20:31");
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger); await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("focuses the missing date first, or the time for a missing/invalid time", () => {
    const ref = createRef<FocusHandle>();
    const { rerender } = render(<DateTimePicker id="focus" ref={ref} value="T10:00" onChange={() => {}} />);
    ref.current!.focus(); expect(screen.getByLabelText("วันที่ (Asia/Bangkok)")).toHaveFocus();
    rerender(<DateTimePicker id="focus" ref={ref} value="2024-02-29T" onChange={() => {}} />);
    ref.current!.focus(); expect(screen.getByLabelText("เวลา (Asia/Bangkok)")).toHaveFocus();
  });
  it("does not normalize minute-only drafts on mount or re-render", () => {
    const onChange = vi.fn();
    const { rerender } = render(<DateTimePicker id="draft" value="1900-01-01T00:00" onChange={onChange} />);
    rerender(<DateTimePicker id="draft" value="1900-01-01T00:00" onChange={onChange} disabled />);
    expect(onChange).not.toHaveBeenCalled();
  });
  it("closes an open calendar when locked and keeps it closed after unlocking", async () => {
    const user = userEvent.setup(); const onChange = vi.fn();
    const { rerender } = render(<DatePicker id="lock" aria-label="date" value="2024-02-29" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "date" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    rerender(<DatePicker id="lock" aria-label="date" value="2024-02-29" onChange={onChange} disabled />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ล้างวันที่" })).toBeDisabled();
    rerender(<DatePicker id="lock" aria-label="date" value="2024-02-29" onChange={onChange} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(onChange).not.toHaveBeenCalled();
  });
  it.each(["0001-01-01", "0099-12-31", "1900-01-01", "2024-02-29", "9999-12-31"])("round trips civil date %s independently of the device timezone", (value) => {
    expect(toDateValue(parseDateValue(value)!)).toBe(value);
  });
  it("rejects invalid dates and preserves partial date-time strings", () => {
    for (const value of ["0000-01-01", "2023-02-29", "2024-02-30", "2024-13-01"]) expect(parseDateValue(value)).toBeUndefined();
    expect(joinDateTime("", "10:00:01")).toBe("T10:00:01");
    expect(splitDateTime("2024-02-29T")).toEqual({ date: "2024-02-29", time: "" });
  });
  it("edits seconds through the native time input without changing the date", async () => {
    const user = userEvent.setup(); render(<DateForm />);
    const time = screen.getByLabelText("เวลา (Asia/Bangkok)");
    expect(time).toHaveAttribute("type", "time"); expect(time).toHaveAttribute("step", "1");
    await selectTime(user, time, "10:20:13");
    expect(screen.getByLabelText("draft")).toHaveTextContent("2024-02-28T10:20:13");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
  it("locks time input and clear action without replacing the controlled draft", () => {
    const onChange = vi.fn();
    const { rerender } = render(<DateTimePicker id="lock-time" value="2024-02-29T10:20:31" onChange={onChange} />);
    rerender(<DateTimePicker id="lock-time" value="2024-02-29T10:20:31" onChange={onChange} disabled />);
    expect(screen.getByLabelText("เวลา (Asia/Bangkok)")).toBeDisabled();
    expect(screen.getByRole("button", { name: "ล้างเวลาธุรกรรม" })).toBeDisabled();
    rerender(<DateTimePicker id="lock-time" value="2024-02-29T10:20:31" onChange={onChange} />);
    expect(screen.getByLabelText("เวลา (Asia/Bangkok)")).toHaveValue("10:20:31");
    expect(onChange).not.toHaveBeenCalled();
  });
  it("selects and clears real options and closes on lock", async () => {
    const user = userEvent.setup(); const onChange = vi.fn();
    const props = { "aria-label": "บัญชี", value: "", onChange, onBlur: vi.fn(), options: [{ id: "cash", name: "เงินสด" }], placeholder: "เลือกบัญชี" };
    const { rerender } = render(<OptionSelect {...props} />);
    await selectValue(user, screen.getByRole("combobox"), "cash"); expect(onChange).toHaveBeenLastCalledWith("cash");
    rerender(<OptionSelect {...props} value="cash" />);
    await selectValue(user, screen.getByRole("combobox"), ""); expect(onChange).toHaveBeenLastCalledWith("");
    await user.click(screen.getByRole("combobox")); rerender(<OptionSelect {...props} disabled />);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    rerender(<OptionSelect {...props} />); expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

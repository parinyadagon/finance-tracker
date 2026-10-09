"use client";

import { useState, useSyncExternalStore } from "react";
import { CalendarIcon } from "lucide-react";
import { th } from "react-day-picker/locale";
import { Calendar } from "./calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Button } from "./button";
import type { DatePickerProps } from "./date-picker";
import { bangkokToday, dateDisplay, monthDisplay, parseDateValue, toDateValue } from "./date-value";

export type CivilDateRange = { from: string; to: string };
type DateRangePickerBindings = {
  value: CivilDateRange; onChange: (value: CivilDateRange) => void;
};

type Props = Omit<DatePickerProps, "value" | "onChange" | "label"> & DateRangePickerBindings;

const desktopQuery = "(min-width: 768px)";
function subscribeLayout(notify: () => void) {
  const query = window.matchMedia?.(desktopQuery);
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
}
function desktopLayout() { return Boolean(window.matchMedia?.(desktopQuery).matches); }

export function DateRangePicker({ value, onChange, onBlur, disabled, ...props }: Props) {
  const [open, setOpen] = useState(false);
  const desktop = useSyncExternalStore(subscribeLayout, desktopLayout, () => false);
  if (disabled && open) setOpen(false);
  const from = parseDateValue(value.from); const to = parseDateValue(value.to);
  const valid = (!value.from || Boolean(from)) && (!value.to || Boolean(to)) && (!from || !to || value.from <= value.to);
  const text = !valid ? "ตรวจสอบช่วงวันที่" : from && to
    ? value.from === value.to ? dateDisplay.format(from) : `${dateDisplay.format(from)} – ${dateDisplay.format(to)}`
    : from ? `ตั้งแต่ ${dateDisplay.format(from)}` : to ? `ถึง ${dateDisplay.format(to)}` : "เลือกช่วงวันที่";
  // An end-only filter remains end-only until the user selects a day. Use its
  // sole bound as the calendar anchor so DayPicker receives a supported range.
  const selected = valid && (from || to) ? { from: from ?? to, to } : undefined;
  return <Popover open={open && !disabled} onOpenChange={(next) => setOpen(next && !disabled)}>
    <PopoverTrigger render={<Button {...props} type="button" variant="outline" disabled={disabled} onBlur={onBlur}
      className="w-full min-w-0 justify-start rounded-field! text-field font-normal whitespace-normal text-left" />}>
      <CalendarIcon data-icon="inline-start" aria-hidden="true" /><span>{text}</span>
    </PopoverTrigger>
    {open && !disabled && <PopoverContent align="start" collisionPadding={4} className="p-0 max-[360px]:max-w-[calc(100vw-8px)]" aria-label="เลือกช่วงวันที่">
      <Calendar mode="range" min={0} selected={selected} defaultMonth={from ?? to ?? bangkokToday()} today={bangkokToday()}
        numberOfMonths={desktop ? 2 : 1} timeZone="UTC" locale={th} autoFocus
        className="max-[360px]:p-0.5 max-[360px]:[&_button]:outline-offset-[-2px]"
        startMonth={parseDateValue("0001-01-01")} endMonth={parseDateValue("9999-12-31")}
        formatters={{ formatCaption: (month) => monthDisplay.format(month) }}
        labels={{ labelPrevious: () => "เดือนก่อน", labelNext: () => "เดือนถัดไป", labelGrid: (month) => monthDisplay.format(month), labelDayButton: (day) => dateDisplay.format(day) }}
        onSelect={(next) => onChange({ from: next?.from ? toDateValue(next.from) : "", to: next?.to ? toDateValue(next.to) : "" })} />
      <div className="grid grid-cols-2 gap-2 p-2">
        <Button type="button" variant="outline" disabled={!value.from} onClick={() => onChange({ ...value, from: "" })}>ล้างวันเริ่มต้น</Button>
        <Button type="button" variant="outline" disabled={!value.to} onClick={() => onChange({ ...value, to: "" })}>ล้างวันสิ้นสุด</Button>
        <Button type="button" variant="ghost" disabled={!value.from && !value.to} onClick={() => onChange({ from: "", to: "" })}>ล้างช่วงวันที่</Button>
        <Button type="button" onClick={() => setOpen(false)}>เสร็จสิ้น</Button>
      </div>
    </PopoverContent>}
  </Popover>;
}

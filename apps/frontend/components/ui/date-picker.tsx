"use client";

import { useRef, useState, type ComponentProps } from "react";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { th } from "react-day-picker/locale";
import { Calendar } from "./calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Button } from "./button";
import { bangkokToday, dateDisplay, monthDisplay, parseDateValue, toDateValue } from "./date-value";

type DatePickerBindings = {
  value: string; onChange: (value: string) => void; onBlur?: () => void; label?: string;
};

export type DatePickerProps = Pick<ComponentProps<"button">, "id" | "name" | "disabled" | "aria-invalid" | "aria-describedby" | "aria-labelledby" | "aria-label" | "ref"> & DatePickerBindings;

export function DatePicker({ value, onChange, onBlur, label = "วันที่", disabled, ref, ...props }: DatePickerProps) {
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  if (disabled && open) setOpen(false);
  const date = parseDateValue(value);
  return <div className="flex min-w-0 items-start gap-1">
    <Popover open={open && !disabled} onOpenChange={(next) => setOpen(next && !disabled)}>
      <PopoverTrigger render={<Button {...props} type="button" variant="outline" disabled={disabled}
        className="min-w-0 flex-1 justify-between rounded-field! text-field font-normal whitespace-normal text-left"
        ref={(element) => { trigger.current = element; if (typeof ref === "function") ref(element); else if (ref) ref.current = element; }}
        onBlur={onBlur} />}>
        <span>{date ? dateDisplay.format(date) : "เลือกวันที่"}</span><ChevronDownIcon data-icon="inline-end" aria-hidden="true" />
      </PopoverTrigger>
      {open && !disabled && <PopoverContent align="start" collisionPadding={4} className="p-0 max-[360px]:max-w-[calc(100vw-8px)]" aria-label={`เลือก${label}`}>
        <Calendar mode="single" required selected={date} defaultMonth={date ?? bangkokToday()} today={bangkokToday()}
          className="max-[360px]:p-0.5 max-[360px]:[&_button]:outline-offset-[-2px]"
          timeZone="UTC" locale={th} autoFocus
          startMonth={parseDateValue("0001-01-01")} endMonth={parseDateValue("9999-12-31")}
          formatters={{ formatCaption: (month) => monthDisplay.format(month) }}
          labels={{ labelPrevious: () => "เดือนก่อน", labelNext: () => "เดือนถัดไป", labelGrid: (month) => monthDisplay.format(month), labelDayButton: (day) => dateDisplay.format(day) }}
          onSelect={(next) => { onChange(toDateValue(next)); onBlur?.(); setOpen(false); }} />
      </PopoverContent>}
    </Popover>
    <Button type="button" variant="ghost" size="icon" disabled={disabled || !value} aria-label={`ล้าง${label}`}
      onClick={() => { onChange(""); onBlur?.(); trigger.current?.focus(); }}><XIcon aria-hidden="true" /></Button>
  </div>;
}

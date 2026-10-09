"use client";

import { useImperativeHandle, useRef, type Ref } from "react";
import { DatePicker, type DatePickerProps } from "./date-picker";
import { Input } from "./input";
import { Button } from "./button";
import { XIcon } from "lucide-react";
import { Field, FieldLabel } from "./field";
import { joinDateTime, parseDateValue, splitDateTime } from "./date-value";

type Focusable = { focus: () => void };
type DateTimePickerIdentity = { id: string; ref?: Ref<Focusable> };

export function DateTimePicker({ ref, id, value, onChange, onBlur, disabled, ...props }: Omit<DatePickerProps, "ref" | "label"> & DateTimePickerIdentity) {
  const dateRef = useRef<HTMLButtonElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const { date, time } = splitDateTime(value);
  useImperativeHandle(ref, () => ({ focus: () => {
    if (!parseDateValue(date)) dateRef.current?.focus();
    else timeRef.current?.focus();
  } }), [date]);
  return <div role="group" aria-label="วันและเวลา (Asia/Bangkok)" className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)]">
    <Field data-disabled={disabled} data-invalid={props["aria-invalid"]}>
      <FieldLabel htmlFor={`${id}-date`}>วันที่ (Asia/Bangkok)</FieldLabel>
      <DatePicker {...props} id={`${id}-date`} label="วันที่ธุรกรรม" ref={dateRef} value={date} disabled={disabled} onBlur={onBlur} onChange={(next) => onChange(joinDateTime(next, time))} />
    </Field>
    <Field data-disabled={disabled} data-invalid={props["aria-invalid"]}>
      <FieldLabel htmlFor={id}>เวลา (Asia/Bangkok)</FieldLabel>
      <div className="flex min-w-0 items-start gap-1">
        <Input {...props} id={id} ref={timeRef} className="min-w-0 flex-1 appearance-none [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none" type="time" step="1"
          value={time} disabled={disabled} onBlur={onBlur} onChange={(event) => onChange(joinDateTime(date, event.target.value))} />
        <Button type="button" variant="ghost" size="icon" disabled={disabled || !time} aria-label="ล้างเวลาธุรกรรม"
          onClick={() => { onChange(joinDateTime(date, "")); onBlur?.(); timeRef.current?.focus(); }}><XIcon aria-hidden="true" /></Button>
      </div>
    </Field>
  </div>;
}

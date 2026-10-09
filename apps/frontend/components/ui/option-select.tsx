"use client";

import { useState, type ComponentProps } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "./select";

type OptionSelectProps = {
  value: string; onChange: (value: string) => void; onBlur: () => void;
  options: SelectOption[]; placeholder: string;
};

type SelectOption = { id: string; name: string };

export function OptionSelect({ value, onChange, options, placeholder, disabled, onBlur, ...props }: Omit<ComponentProps<typeof SelectTrigger>, "value" | "onChange" | "onBlur"> & OptionSelectProps) {
  const [open, setOpen] = useState(false);
  if (disabled && open) setOpen(false);
  const items = [{ value: null, label: placeholder }, ...options.map(({ id, name }) => ({ value: id, label: name }))];
  return <Select items={items} value={value || null} disabled={disabled} open={open && !disabled} onOpenChange={(next) => setOpen(next && !disabled)} onValueChange={(next) => onChange(next ?? "")}>
    <SelectTrigger {...props} className="w-full" disabled={disabled} onBlur={onBlur}><SelectValue placeholder={placeholder} /></SelectTrigger>
    <SelectContent alignItemWithTrigger={false}><SelectGroup>
      {items.map((item) => <SelectItem key={item.value ?? "placeholder"} value={item.value} data-value={item.value ?? ""}>{item.label}</SelectItem>)}
    </SelectGroup></SelectContent>
  </Select>;
}

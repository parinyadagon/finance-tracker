import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TransactionTypeNavigation } from "./transaction-type-navigation";

it.each([
  { type: "income" as const, selected: "รายรับ", target: "รายจ่าย", key: "{ArrowRight}", next: "expense" },
  { type: "transfer" as const, selected: "โอนเงิน", target: "รายจ่าย", key: "{ArrowLeft}", next: "expense" },
  { type: "expense" as const, selected: "รายจ่าย", target: "รายรับ", key: "{ArrowLeft}", next: "income" },
])("links the $type tab to its panel and activates another type only on Enter", async ({ type, selected, target, key, next }) => {
  const onTypeChange = vi.fn();
  const user = userEvent.setup();
  render(<TransactionTypeNavigation type={type} onTypeChange={onTypeChange}><p>ข้อมูลฟอร์ม</p></TransactionTypeNavigation>);
  const active = screen.getByRole("tab", { name: selected });
  expect(active).toHaveAttribute("aria-selected", "true");
  const panel = screen.getByRole("tabpanel", { name: selected });
  expect(active).toHaveAttribute("aria-controls", panel.id);
  expect(panel).toHaveTextContent("ข้อมูลฟอร์ม");
  active.focus();
  await user.keyboard(key);
  expect(screen.getByRole("tab", { name: target })).toHaveFocus();
  expect(onTypeChange).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(onTypeChange).toHaveBeenCalledExactlyOnceWith(next);
});

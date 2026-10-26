import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { currentBangkokMonth, Dashboard } from "./dashboard";

describe("Dashboard", () => {
  it("selects the current month in Bangkok at the UTC date boundary", () => {
    expect(currentBangkokMonth(new Date("2026-09-30T18:00:00Z"))).toBe("2026-10");
  });

  it("keeps one exact total when the same negative account moves between active and archived groups", () => {
    const account = { id: "archived", name: "เก็บเงิน", type: "cash", openingBalanceMinor: "0", balanceMinor: "-500", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: true, archived: false };
    const second = { ...account, id: "active", name: "เงินสด", balanceMinor: "1000" };
    const result = render(<Dashboard month="2026-10" accounts={[account, second]} />);
    expect(screen.getByLabelText("ยอดเงินรวม ฿5.00")).toBeVisible();
    result.rerender(<Dashboard month="2026-10" accounts={[{ ...account, archived: true, version: 2 }, second]} />);
    expect(screen.getByLabelText("ยอดเงินรวม ฿5.00")).toBeVisible();
    expect(screen.getByRole("list", { name: "บัญชีที่เก็บไว้" })).toHaveTextContent("เก็บเงิน");
    expect(screen.getByRole("list", { name: "บัญชีที่ใช้งาน" })).not.toHaveTextContent("เก็บเงิน");
  });

  it("shows current month, total balance and active accounts without treating opening balance as income", () => {
    render(<Dashboard month="2026-09" accounts={[
      { id: "a", name: "เงินสด", type: "cash", openingBalanceMinor: "-125075", balanceMinor: "-125075", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false, archived: false },
      { id: "b", name: "ธนาคาร", type: "bank", openingBalanceMinor: "200000", balanceMinor: "200000", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false, archived: false },
    ]} />);
    expect(screen.getByRole("heading", { name: "ภาพรวมเดือนกันยายน 2026" })).toBeVisible();
    expect(screen.getByText("ยอดเงินรวม")).toBeVisible();
    expect(screen.getByText("฿749.25")).toBeVisible();
    expect(screen.getAllByText("เงินสด")[0]).toBeVisible();
    expect(screen.getByText("ธนาคาร")).toBeVisible();
    expect(screen.getAllByText(/ยอดติดลบ/)[0]).toBeVisible();
    expect(screen.queryByText("รายรับ")).not.toBeInTheDocument();
  });

  it("keeps exact large balances and full account names in one accessible list", () => {
    const name = "บัญชีธนาคารสำหรับเงินออมระยะยาวและค่าใช้จ่ายของครอบครัว";
    render(<Dashboard month="2026-10" accounts={[
      { id: "large", name, type: "bank", openingBalanceMinor: "9007199254740993", balanceMinor: "9007199254740993", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false, archived: false },
      { id: "cash", name: "เงินสด", type: "cash", openingBalanceMinor: "1", balanceMinor: "1", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false, archived: false },
    ]} />);
    expect(screen.getByLabelText("ยอดเงินรวม ฿90,071,992,547,409.94")).toBeVisible();
    expect(screen.getByText("฿90,071,992,547,409.93")).toBeVisible();
    expect(screen.getByText(name)).toBeVisible();
    expect(screen.getAllByRole("list", { name: "บัญชีที่ใช้งาน" })).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

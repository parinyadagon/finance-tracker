import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { currentBangkokMonth, Dashboard } from "./dashboard";

describe("Dashboard", () => {
  it("selects the current month in Bangkok at the UTC date boundary", () => {
    expect(currentBangkokMonth(new Date("2026-09-30T18:00:00Z"))).toBe("2026-10");
  });

  it("shows current month, total balance and active accounts without treating opening balance as income", () => {
    render(<Dashboard month="2026-09" accounts={[
      { id: "a", name: "เงินสด", type: "cash", openingBalanceMinor: "-125075", balanceMinor: "-125075", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false },
      { id: "b", name: "ธนาคาร", type: "bank", openingBalanceMinor: "200000", balanceMinor: "200000", trackingStartDate: "2026-09-24", version: 1, hasBeenUsed: false },
    ]} />);
    expect(screen.getByRole("heading", { name: "ภาพรวมเดือนกันยายน 2569" })).toBeVisible();
    expect(screen.getByText("ยอดเงินรวม")).toBeVisible();
    expect(screen.getByText("฿749.25")).toBeVisible();
    expect(screen.getAllByText("เงินสด")[0]).toBeVisible();
    expect(screen.getByText("ธนาคาร")).toBeVisible();
    expect(screen.getAllByText(/ยอดติดลบ/)[0]).toBeVisible();
    expect(screen.queryByText("รายรับ")).not.toBeInTheDocument();
  });
});

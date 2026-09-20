import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { ThemeProvider } from "@/providers/theme-provider";

import { AppShell } from "./app-shell";
import { AuthShell } from "./auth-shell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/transactions",
}));

function renderWithTheme(children: React.ReactNode) {
  return render(
    <ThemeProvider initialTheme="system">{children}</ThemeProvider>,
  );
}

describe("AuthShell", () => {
  it("provides the Thai auth frame and theme control without inventing a form", () => {
    renderWithTheme(
      <AuthShell>
        <h1>เนื้อหาทดสอบ</h1>
      </AuthShell>,
    );

    expect(screen.getByText("Finance Tracker")).toBeInTheDocument();
    expect(screen.getByText("จัดการเงินของคุณให้ชัดเจนขึ้น")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "เนื้อหาทดสอบ" })).toBeVisible();
    expect(screen.getByRole("group", { name: "เลือกธีม" })).toBeVisible();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("renders actions supplied by the route composition", () => {
    renderWithTheme(
      <AuthShell actions={<Button>ออกจากระบบทดสอบ</Button>}>
        <h1>เตรียมเริ่มต้นใช้งาน</h1>
      </AuthShell>,
    );

    expect(
      screen.getByRole("button", { name: "ออกจากระบบทดสอบ" }),
    ).toBeVisible();
  });
});

describe("AppShell", () => {
  it("renders one navigation tree from the shared model", () => {
    renderWithTheme(
      <AppShell
        actions={<Button>ออกจากระบบทดสอบ</Button>}
        username="parinya"
        email="owner@example.com"
      >
        <h1>หน้าจริง</h1>
      </AppShell>,
    );

    const navigation = screen.getByRole("navigation", { name: "เมนูหลัก" });
    const links = within(navigation).getAllByRole("link");

    expect(screen.getAllByRole("navigation", { name: "เมนูหลัก" })).toHaveLength(1);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/",
      "/transactions",
      "/transactions/new",
      "/budget",
      "/reports",
      "/settings",
    ]);
    expect(
      within(navigation).getByRole("link", { name: "รายการ" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("parinya")).toBeVisible();
    expect(screen.getByText("owner@example.com")).toBeVisible();
    expect(screen.getByRole("heading", { name: "หน้าจริง" })).toBeVisible();
    expect(screen.getByRole("group", { name: "เลือกธีม" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "ออกจากระบบทดสอบ" }),
    ).toBeVisible();
  });
});

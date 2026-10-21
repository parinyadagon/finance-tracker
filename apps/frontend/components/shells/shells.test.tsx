import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { ThemeProvider } from "@/providers/theme-provider";

import { AppShell } from "./app-shell";
import { AppNavigation } from "./app-navigation";
import { AuthShell } from "./auth-shell";

const navigationState = vi.hoisted(() => ({ pathname: "/transactions" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigationState.pathname,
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
  it.each([
    ["/transactions/new", "เพิ่มรายการ"],
    ["/transactions/new/transfer", "เพิ่มรายการ"],
    ["/transactions/123/edit", "รายการ"],
    ["/settings/accounts", "ตั้งค่า"],
    ["/", "หน้าแรก"],
  ])("marks only the correct menu for %s", (pathname, label) => {
    navigationState.pathname = pathname;
    renderWithTheme(
      <AppShell username="demo-user" email="owner@example.com">
        <h1>หน้าจริง</h1>
      </AppShell>,
    );
    const nav = screen.getByRole("navigation", { name: "เมนูหลัก" });
    expect(within(nav).getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page")).toHaveLength(1);
  });

  it("renders one navigation tree from the shared model", () => {
    navigationState.pathname = "/transactions";
    renderWithTheme(
      <AppShell
        actions={<Button>ออกจากระบบทดสอบ</Button>}
        username="demo-user"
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
      "/settings",
    ]);
    expect(within(navigation).getAllByRole("listitem")).toHaveLength(6);
    expect(
      within(navigation).getByRole("link", { name: "รายการ" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("demo-user")).toBeVisible();
    expect(screen.getByText("owner@example.com")).toBeVisible();
    expect(screen.getByRole("heading", { name: "หน้าจริง" })).toBeVisible();
    expect(screen.getByRole("group", { name: "เลือกธีม" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "ออกจากระบบทดสอบ" }),
    ).toBeVisible();
  });
});

describe("AppNavigation availability", () => {
  it("keeps planned destinations disabled and outside keyboard navigation", async () => {
    const user = userEvent.setup();
    navigationState.pathname = "/transactions";
    render(<AppNavigation />);
    const navigation = screen.getByRole("navigation", { name: "เมนูหลัก" });
    const originalURL = window.location.href;

    for (const label of ["งบประมาณ", "รายงาน"]) {
      const item = within(navigation).getByRole("button", {
        name: `${label} ยังไม่พร้อมใช้งาน`,
      });
      expect(item).toBeDisabled();
      expect(item).not.toHaveAttribute("href");
      expect(item).not.toHaveAttribute("aria-current");
      expect(within(navigation).queryByRole("link", { name: label })).not.toBeInTheDocument();
      await user.click(item);
      expect(window.location.href).toBe(originalURL);
    }

    for (const label of ["หน้าแรก", "รายการ", "เพิ่มรายการ", "ตั้งค่า"]) {
      await user.tab();
      expect(within(navigation).getByRole("link", { name: label })).toHaveFocus();
    }
    await user.tab();
    await user.keyboard("{Enter} ");
    expect(document.body).toHaveFocus();
    expect(window.location.href).toBe(originalURL);
  });

  it.each(["/budget", "/reports/detail"])("does not mark an unavailable route current for %s", (pathname) => {
    navigationState.pathname = pathname;
    render(<AppNavigation />);
    const navigation = screen.getByRole("navigation", { name: "เมนูหลัก" });
    expect(within(navigation).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page")).toHaveLength(0);
  });
});

import type { Page } from "@playwright/test";

export async function changePassword(page: Page, password: string) {
  await page.getByRole("button", { name: "เปลี่ยนรหัสผ่าน", exact: true }).click();
  await page.getByLabel("รหัสผ่านใหม่").fill(password);
  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith("/api/auth/change-password") &&
      candidate.request().method() === "POST",
  );
  await page.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }).click();
  return response;
}

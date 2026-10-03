import { verifyFormDialogPresentation } from "./form-dialog-presentation-fixture";
import { verifyControlPresentation } from "./control-presentation-fixture";
import { chooseAccountType, chooseDate, dateText } from "./controls";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const accounts = [
  { name: "ธนาคารทดสอบ", type: "bank", typeLabel: "ธนาคาร", inputBalance: "1,250.75", minor: "125075", formatted: "฿1,250.75" },
  { name: "กระเป๋าเงินทดสอบ", type: "e_wallet", typeLabel: "กระเป๋าเงิน", inputBalance: "0.00", minor: "0", formatted: "฿0.00" },
] as const;
const trackingStartDate = "2026-09-24";

export async function verifyAccountManagement(page: Page, testInfo: TestInfo) {
  const originalViewport = page.viewportSize();
  const card = (name: string) => page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name, exact: true }),
  });

  await test.step("adds two accounts from Settings through the real API", async () => {
    await page.getByRole("link", { name: "ตั้งค่า", exact: true }).click();
    await page.getByRole("link", { name: "จัดการบัญชีการเงิน" }).click();
    await expect(page).toHaveURL(/\/settings\/accounts$/);

    for (const account of accounts) {
      await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
      await page.getByLabel("ชื่อบัญชี").fill(account.name);
      await chooseAccountType(page, account.typeLabel);
      await page.getByLabel("ยอดตั้งต้น (บาท)").fill(account.inputBalance);
      await chooseDate(page, page.getByLabel("วันที่เริ่มติดตาม", { exact: true }), trackingStartDate);
      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/accounts") && response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
      const response = await responsePromise;
      expect(response.status()).toBe(201);
      expect(response.request().postDataJSON()).toEqual({
        name: account.name, type: account.type, openingBalanceMinor: account.minor, trackingStartDate,
      });
      expect(await response.json()).toMatchObject({
        name: account.name, type: account.type, openingBalanceMinor: account.minor,
        balanceMinor: account.minor, trackingStartDate, version: 1,
      });
      await expect(card(account.name)).toBeVisible();
      await expect(page.getByRole("dialog", { name: "เพิ่มบัญชีการเงิน" })).not.toBeVisible();
    }
  });

  await test.step("retains all account fields after reload", async () => {
    await page.reload();
    for (const account of accounts) {
      await expect(card(account.name).getByText(account.typeLabel, { exact: true })).toBeVisible();
      await expect(card(account.name).getByText(`ยอดตั้งต้น: ${account.formatted}`, { exact: true })).toBeVisible();
      await expect(card(account.name).getByText(`ยอดคงเหลือ: ${account.formatted}`, { exact: true })).toBeVisible();
      await expect(card(account.name).getByText("วันที่เริ่มติดตาม: 24/09/2026", { exact: true })).toBeVisible();
    }
  });

  await test.step("supports keyboard activation, labels and validation focus", async () => {
    await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
    const submit = page.getByRole("button", { name: "เพิ่มบัญชี", exact: true });
    const name = page.getByLabel("ชื่อบัญชี");
    const cash = page.getByRole("button", { name: "เงินสด", exact: true });
    const bank = page.getByRole("button", { name: "ธนาคาร", exact: true });
    const balance = page.getByLabel("ยอดตั้งต้น (บาท)");

    await submit.focus();
    await page.keyboard.press("Enter");
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#accounts-name-error")).toBeVisible();

    await name.fill("บัญชีตรวจคีย์บอร์ด");
    await submit.focus();
    await page.keyboard.press("Enter");
    await expect(cash).toBeFocused();
    await expect(page.locator("#accounts-type-error")).toHaveText("กรุณาเลือกประเภทบัญชี");

    await name.focus();
    await page.keyboard.press("Tab");
    await expect(cash).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(bank).toBeFocused();
    await page.keyboard.press("Space");
    await expect(bank).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Tab");
    await expect(balance).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(bank).toBeFocused();

    await balance.fill("invalid");
    await submit.focus();
    await page.keyboard.press("Enter");
    await expect(balance).toBeFocused();
    await expect(balance).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#accounts-balance-error")).toBeVisible();
    await expect(name).toHaveValue("บัญชีตรวจคีย์บอร์ด");
  });

  await test.step("renders accounts, form and validation at mobile, iPad and desktop sizes", async () => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole("dialog", { name: "เพิ่มบัญชีการเงิน" })).toBeVisible();
      for (const label of ["ชื่อบัญชี", "ยอดตั้งต้น (บาท)", "วันที่เริ่มติดตาม"]) {
        const input = page.getByLabel(label, { exact: true });
        await expect(input).toBeVisible();
        const bounds = await input.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.width).toBeGreaterThan(0);
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
      }
      await expect(page.locator("#accounts-balance-error")).toBeVisible();
      await expect(page.getByRole("button", { name: "เพิ่มบัญชี", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: testInfo.outputPath(`accounts-${viewport.width}x${viewport.height}.png`), fullPage: true });
    }
  });

  await test.step("focuses the name field after switching account forms", async () => {
    const addNew = page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true });
    await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await expect(addNew).toBeFocused();
    await addNew.press("Space");
    await expect(page.getByLabel("ชื่อบัญชี")).toHaveValue("บัญชีตรวจคีย์บอร์ด");
    await expect(page.locator("#accounts-balance-error")).toBeVisible();
    await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await page.getByRole("button", { name: "แก้ไข ธนาคารทดสอบ", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await expect(page.getByRole("button", { name: "กรอกต่อ", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "กรอกต่อ", exact: true }).click();
    await expect(page.getByLabel("ชื่อบัญชี")).toHaveValue("บัญชีตรวจคีย์บอร์ด");
    await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await page.getByRole("button", { name: "แก้ไข ธนาคารทดสอบ", exact: true }).click();
    await page.getByRole("button", { name: "ทิ้งข้อมูล", exact: true }).click();
    await expect(page.getByLabel("ชื่อบัญชี")).toBeFocused();
    await expect(page.getByLabel("ชื่อบัญชี")).toHaveValue("ธนาคารทดสอบ");
    await expect(page.getByLabel("ยอดตั้งต้น (บาท)")).toHaveValue("1250.75");
    await expect(page.getByLabel("วันที่เริ่มติดตาม", { exact: true })).toContainText(dateText(trackingStartDate));
    await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await addNew.press("Space");
    await expect(page.getByLabel("ชื่อบัญชี")).toBeFocused();
    await expect(page.getByLabel("ชื่อบัญชี")).toHaveValue("");
  });

  await verifyFormDialogPresentation(page, testInfo, "accounts", "เพิ่มบัญชีใหม่", "ชื่อบัญชี");
  await verifyControlPresentation(page, testInfo, "accounts", [], "วันที่เริ่มติดตาม");
  if (originalViewport) await page.setViewportSize(originalViewport);
  await page.getByRole("button", { name: "ปิด", exact: true }).click();
  await page.getByRole("link", { name: "หน้าแรก", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

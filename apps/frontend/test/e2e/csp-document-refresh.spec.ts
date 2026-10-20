import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

const execute = promisify(execFile);
const stylesheetSelector = 'style[data-href="base-ui-disable-scrollbar"]';
type CSPPhase = "login" | "healthy-dashboard" | "outage" | "afterRetry" | "beforeSelect" | "afterSelect" | "hardreload";
type CSPViolationReceipt = { phase: CSPPhase; effectiveDirective: string; violatedDirective: string; disposition: string; blockedResource: string };

test.use({ timezoneId: "Asia/Bangkok", trace: "off", video: "off", screenshot: "off" });
test.describe.configure({ retries: 0 });

test("document CSP survives RouteUnavailable retry before the first Base UI stylesheet", async ({ page, baseURL }, info) => {
  test.skip(process.env.CSP_DOCUMENT_REFRESH_E2E !== "1", "CSP_DOCUMENT_REFRESH_E2E=1 opts into an official Preview database stop/start");
  test.setTimeout(180_000);
  if (new URL(baseURL ?? "").origin !== "https://preview.finance-tracker.localhost") throw new Error("Document CSP requires official HTTPS Preview");
  const identifier = process.env.FT16_OWNER_IDENTIFIER;
  const password = process.env.FT16_OWNER_PASSWORD;
  if (!identifier || !password) throw new Error("Existing FT16 owner login credentials are required");
  let databaseUnavailable = false;
  let phase: CSPPhase = "login";
  const cspViolationDetails: CSPViolationReceipt[] = [];
  const receipt = {
    unavailableBeforeRefresh: false,
    stylesheetAbsentBeforeRefresh: false,
    refreshWasRSC: false,
    documentNonceUnchanged: false,
    firstStylesheetNonceMatches: false,
    firstStylesheetApplied: false,
    freshDocumentNonceChanged: false,
    freshStylesheetNonceMatches: false,
    freshStylesheetApplied: false,
    databaseRestored: false,
    cspConsoleErrors: 0,
    cspViolationEvents: 0,
    styleCSPViolationEvents: 0,
    pageErrors: 0,
    expectedAvailabilityErrors: 0,
    legacyPlannedNavigation404s: 0,
    unexpectedConsoleErrors: 0,
  };
  page.on("pageerror", () => { receipt.pageErrors += 1; });
  page.on("console", message => {
    if (message.text().startsWith("CSP_DOCUMENT_VIOLATION|")) {
      const [, effectiveDirective, violatedDirective, disposition, blockedResource] = message.text().split("|");
      if (!effectiveDirective || !violatedDirective || !disposition || !blockedResource) throw new Error("Invalid safe CSP diagnostic");
      cspViolationDetails.push({ phase, effectiveDirective, violatedDirective, disposition, blockedResource });
      return;
    }
    if (message.type() !== "error") return;
    if (/content security policy|violates.*directive|refused to apply inline style/i.test(message.text())) receipt.cspConsoleErrors += 1;
    else if (databaseUnavailable && /503/.test(message.text())) receipt.expectedAvailabilityErrors += 1;
    else if (/404/.test(message.text()) && /\/(budget|reports)(?:\?|$)/.test(message.location().url)) receipt.legacyPlannedNavigation404s += 1;
    else receipt.unexpectedConsoleErrors += 1;
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", event => {
      const effectiveDirective = event.effectiveDirective.split(" ")[0];
      const violatedDirective = event.violatedDirective.split(" ")[0];
      const resource = event.blockedURI === "eval" ? "eval" : event.blockedURI === "inline" ? "inline" : "other";
      console.info(["CSP_DOCUMENT_VIOLATION", effectiveDirective, violatedDirective, event.disposition, resource].join("|"));
    });
  });
  async function database(action: "db-stop" | "db-start") {
    const result = await execute("C:/Program Files/Git/bin/bash.exe", ["infra/app.sh", action, "--mode", "preview"], {
      cwd: resolve(process.cwd(), "../.."),
      env: { ...process.env, GOMAXPROCS: "2", GOFLAGS: "-p=2", FINANCE_CI_RESOURCE_MODE: "desktop" },
      timeout: 90_000,
      maxBuffer: 2_000_000,
    });
    await writeFile(info.outputPath(`${action}.log`), result.stdout + result.stderr);
    await writeFile(info.outputPath(`${action}.exit`), "0\n");
  }
  try {
    await page.goto("/login");
    await expect.poll(async () => {
      await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
      return page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid");
    }).toBe("true");
    await page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).fill(identifier);
    await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
    const login = page.waitForResponse(response => response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
    await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
    expect((await login).status()).toBe(200);
    await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
    phase = "healthy-dashboard";
    try {
      phase = "outage";
      databaseUnavailable = true;
      await database("db-stop");
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "เปิดหน้านี้ไม่ได้", exact: true })).toBeVisible();
      receipt.unavailableBeforeRefresh = true;
      receipt.stylesheetAbsentBeforeRefresh = await page.locator(stylesheetSelector).count() === 0;
      expect(receipt.stylesheetAbsentBeforeRefresh).toBe(true);
    } finally {
      await database("db-start");
      receipt.databaseRestored = true;
      databaseUnavailable = false;
    }
    const originalNonce = await page.locator("script[nonce]").first().evaluate(script => script instanceof HTMLScriptElement ? script.nonce : "");
    expect(Boolean(originalNonce)).toBe(true);
    const refresh = page.waitForResponse(response => response.request().headers().rsc === "1" && new URL(response.url()).pathname === "/");
    phase = "afterRetry";
    await page.getByRole("button", { name: "ลองอีกครั้ง", exact: true }).click();
    receipt.refreshWasRSC = (await refresh).ok();
    await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
    phase = "beforeSelect";
    await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
    await expect(page.getByRole("heading", { name: "เพิ่มรายรับ", exact: true })).toBeVisible();
    expect(await page.locator(stylesheetSelector).count()).toBe(0);
    phase = "afterSelect";
    await page.getByLabel("บัญชีปลายทาง", { exact: true }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    const firstStyle = await page.locator(stylesheetSelector).evaluate((style, nonce) => ({
      documentNonceUnchanged: document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce === nonce,
      firstStylesheetNonceMatches: style instanceof HTMLStyleElement && style.nonce === nonce,
      firstStylesheetApplied: style instanceof HTMLStyleElement && style.sheet !== null,
    }), originalNonce);
    Object.assign(receipt, firstStyle);
    await page.keyboard.press("Escape");
    phase = "hardreload";
    await page.reload();
    await expect(page.getByRole("heading", { name: "เพิ่มรายรับ", exact: true })).toBeVisible();
    await page.getByLabel("บัญชีปลายทาง", { exact: true }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    Object.assign(receipt, await page.locator(stylesheetSelector).evaluate((style, nonce) => {
      const documentNonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
      return {
        freshDocumentNonceChanged: Boolean(documentNonce) && documentNonce !== nonce,
        freshStylesheetNonceMatches: style instanceof HTMLStyleElement && style.nonce === documentNonce,
        freshStylesheetApplied: style instanceof HTMLStyleElement && style.sheet !== null,
      };
    }, originalNonce));
    receipt.cspViolationEvents = cspViolationDetails.length;
    receipt.styleCSPViolationEvents = cspViolationDetails.filter(event => event.effectiveDirective.startsWith("style-src")).length;
    expect(receipt).toMatchObject({
      unavailableBeforeRefresh: true, stylesheetAbsentBeforeRefresh: true, refreshWasRSC: true,
      documentNonceUnchanged: true, firstStylesheetNonceMatches: true, firstStylesheetApplied: true,
      freshDocumentNonceChanged: true, freshStylesheetNonceMatches: true, freshStylesheetApplied: true,
      databaseRestored: true, cspConsoleErrors: 0, styleCSPViolationEvents: 0, pageErrors: 0,
      unexpectedConsoleErrors: 0, legacyPlannedNavigation404s: 0,
    });
  } finally {
    receipt.cspViolationEvents = cspViolationDetails.length;
    receipt.styleCSPViolationEvents = cspViolationDetails.filter(event => event.effectiveDirective.startsWith("style-src")).length;
    await writeFile(info.outputPath("csp-document-refresh-receipt.json"), JSON.stringify({ ...receipt, cspViolationDetails }, null, 2));
  }
});

import { expect, type APIResponse, type Page, type Route, type TestInfo } from "@playwright/test";
import { isIncomeResponse, isTransactionPage } from "@/features/transactions/api/contract";
import { isTransactionDetail } from "@/lib/api/transaction";
import { chooseOption } from "./controls";
import { resolveAPIRequestTarget } from "./request-target";

type FixtureTransaction = { id: string; note: string };
type Evidence = { scenario: string; passed: boolean; faultInjection?: "abort browser read" | "replay earlier real RSC"; version?: number };
type FlightIdentity = { tree: string; query: string };
function flightQuery(url: URL) {
  const query = new URLSearchParams(url.search);
  query.delete("_rsc"); query.sort();
  return query.toString();
}
function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

export async function loginReconciliationFixture(page: Page, username: string, password: string) {
  await page.goto("/login");
  await expect.poll(async () => {
    await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
    return page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).fill(username);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  const response = page.waitForResponse((item) => item.url().endsWith("/api/auth/login") && item.request().method() === "POST");
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
}

export async function verifyTransactionReadReconciliation(page: Page, info: TestInfo) {
  const marker = `REF05-${Date.now().toString(36)}`;
  const evidence: Evidence[] = [];
  const navigation = page.getByRole("navigation", { name: "เมนูหลัก" });
  const results = page.locator('section[aria-labelledby="txn-results-title"]');
  const row = (item: FixtureTransaction) => results.getByRole("listitem").filter({ hasText: item.note });
  const undo = (item: FixtureTransaction) => page.locator(`button[aria-describedby="undo-summary-${item.id}"]`);
  async function create(suffix: string): Promise<FixtureTransaction> {
    await navigation.getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
    await expect(page.getByRole("heading", { name: "เพิ่มรายรับ", exact: true })).toBeVisible();
    await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), { index: 1 });
    await chooseOption(page, page.getByLabel("หมวดรายรับ", { exact: true }), { index: 1 });
    await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("1.25");
    const note = `${marker}-${suffix}`;
    await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(note);
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/transactions/income") && response.request().method() === "POST");
    await page.getByRole("button", { name: "บันทึกรายรับ", exact: true }).click();
    const response = await saved;
    expect(response.status()).toBe(201);
    const body: unknown = await response.json();
    if (!isIncomeResponse(body)) throw new Error("Invalid fixture create response");
    await expect(page.getByText("บันทึกรายรับแล้ว", { exact: true })).toBeVisible();
    return { id: body.id, note };
  }
  async function remove(item: FixtureTransaction) {
    await row(item).getByRole("button", { name: /^ลบรายการ/ }).click();
    const deleted = page.waitForResponse((response) => response.url().endsWith(`/api/transactions/${item.id}`) && response.request().method() === "DELETE");
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    expect((await deleted).status()).toBe(200);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  }
  async function verifyTotal(query: string) {
    const raw: unknown = await page.evaluate(async (query) => {
      const response = await fetch(`/api/transactions?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Fixture page read failed");
      return response.json();
    }, query);
    if (!isTransactionPage(raw)) throw new Error("Invalid fixture page response");
    await expect(results).toContainText(`${raw.total} รายการ`);
    return raw;
  }

  const target = await create("target");
  const sacrificial = await create("capture");
  await navigation.getByRole("link", { name: "รายการ", exact: true }).click();
  const query = new URLSearchParams({ pageSize: "20", search: marker }).toString();
  await page.getByLabel("ค้นหาในหมายเหตุ", { exact: true }).fill(marker);
  await page.getByRole("button", { name: "ค้นหาและกรอง", exact: true }).click();
  await expect(row(target)).toHaveCount(1);
  await expect(row(sacrificial)).toHaveCount(1);
  let earlier: APIResponse | undefined;
  let identity: FlightIdentity | undefined;
  let replayNext = false;
  const captured = gate(), releaseReplay = gate(), replayed = gate();
  const serverTarget = resolveAPIRequestTarget(new URL(page.url()).origin);
  const isFlight = (url: URL) => url.pathname === "/transactions" && url.searchParams.has("_rsc");
  const flight = async (route: Route) => {
    const headers = await route.request().allHeaders();
    if (route.request().method() !== "GET" || headers.rsc !== "1" || headers["next-router-prefetch"] || headers["next-router-segment-prefetch"]) { await route.continue(); return; }
    const url = new URL(route.request().url());
    if (replayNext && earlier && identity) {
      expect(headers["next-router-state-tree"] === identity.tree).toBe(true);
      expect(flightQuery(url) === identity.query).toBe(true);
      await releaseReplay.promise;
      await route.fulfill({ response: earlier });
      replayNext = false;
      replayed.release();
      return;
    }
    if (earlier) { await route.continue(); return; }
    const tree = headers["next-router-state-tree"];
    if (!tree) throw new Error("Expected App Router state tree on captured RSC read");
    identity = { tree, query: flightQuery(url) };
    earlier = await route.fetch({ url: `${serverTarget.baseURL}${url.pathname}${url.search}`, headers: { ...headers, Host: serverTarget.host } });
    expect(earlier.status()).toBe(200);
    expect(earlier.headers()["content-type"]?.startsWith("text/x-component")).toBe(true);
    expect((await earlier.text()).includes(target.note)).toBe(true);
    await route.fulfill({ response: earlier });
    captured.release();
  };
  await page.route(isFlight, flight);
  try {
    await remove(sacrificial);
    await captured.promise;
    await expect(row(target)).toHaveCount(1);
    replayNext = true;
    await page.getByLabel("ค้นหาในหมายเหตุ", { exact: true }).fill("unsent filter draft");
    await remove(target);
    await expect(results.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
    await verifyTotal(query);
    const returnedFlight = page.waitForResponse((response) => isFlight(new URL(response.url())) && response.request().method() === "GET");
    releaseReplay.release();
    await replayed.promise;
    await (await returnedFlight).finished();
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(row(target)).toHaveCount(0);
    await expect(page.getByLabel("ค้นหาในหมายเหตุ", { exact: true })).toHaveValue("unsent filter draft");
    evidence.push({ scenario: "earlier real same-query RSC cannot revive a deleted row after fresh browser read", passed: true, faultInjection: "replay earlier real RSC" });
    evidence.push({ scenario: "server pagination total is displayed without a second deduction", passed: true });
  } finally { releaseReplay.release(); await page.unroute(isFlight, flight); }

  await undo(target).click();
  await expect(row(target)).toHaveCount(1);
  const detail: unknown = await page.evaluate(async (id) => (await fetch(`/api/transactions/${id}`, { cache: "no-store" })).json(), target.id);
  if (!isTransactionDetail(detail)) throw new Error("Invalid fixture detail response");
  expect(detail.version).toBe(3);
  evidence.push({ scenario: "Undo admits restored server representation", passed: true, version: detail.version });
  for (const type of ["income", "expense"] as const) {
    await navigation.getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
    if (type === "expense") await page.getByRole("tab", { name: "รายจ่าย", exact: true }).click();
    await expect(page.locator('section[aria-labelledby="recent-transactions-title"]').getByText(target.note, { exact: true })).toBeVisible();
    evidence.push({ scenario: `${type} navigation reads current recent transactions after prune and Undo`, passed: true });
  }
  await navigation.getByRole("link", { name: "รายการ", exact: true }).click();
  await page.getByLabel("ค้นหาในหมายเหตุ", { exact: true }).fill(marker);
  await page.getByRole("button", { name: "ค้นหาและกรอง", exact: true }).click();
  await expect(row(target)).toHaveCount(1);
  let failReads = true;
  const listRead = (url: URL) => url.pathname === "/api/transactions";
  const failRead = async (route: Route) => { if (failReads) await route.abort("failed"); else await route.continue(); };
  await page.route(listRead, failRead);
  try {
    await remove(target);
    await expect(results.getByRole("button", { name: "ลองอีกครั้ง", exact: true })).toBeVisible();
    await expect(row(target)).toHaveCount(0);
    failReads = false;
    await results.getByRole("button", { name: "ลองอีกครั้ง", exact: true }).click();
    await expect(results.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
    await verifyTotal(query);
    evidence.push({ scenario: "failed read hides stale data and explicit retry admits fresh server page", passed: true, faultInjection: "abort browser read" });
    await expect(undo(target)).toHaveCount(0, { timeout: 15000 });
    await expect(row(target)).toHaveCount(0);
    evidence.push({ scenario: "Undo expiry does not revive a deleted row", passed: true });
    const path = info.outputPath("ref05-results-heading.png");
    await page.locator("#txn-results-title").screenshot({ path });
    await info.attach("ref05-results-heading", { path, contentType: "image/png" });
  } finally { await page.unroute(listRead, failRead); }
  await info.attach("ref05-redacted-evidence", { body: Buffer.from(JSON.stringify(evidence, null, 2)), contentType: "application/json" });
}

import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { openFT13Database } from "./transaction-edit-database-fixture";

// Read-only inspection reuses the explicit local Preview/database guards.
export async function verifyPersistedSessionExpiry(page: Page) {
  const origin = new URL(page.url()).origin;
  const db = openFT13Database(origin);
  const session = (await page.context().cookies()).find(cookie => cookie.name === "__Host-finance_session");
  if (!session) throw new Error("Backend validation requires the existing Auth fixture session");
  const hash = createHash("sha256").update(session.value).digest("hex");
  const expiry = db.query(`SELECT floor(extract(epoch FROM s.expires_at)) FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=decode('${hash}','hex') AND u.username ~ '^e2e_[a-z0-9]+$';`);
  expect(expiry).toMatch(/^\d+$/);
  expect(Math.floor(session.expires)).toBe(Number(expiry));
  return session;
}

type RefactorEvidence = { requestId: string; route: string; status: number };

type CSRFTokenResponse = { token: string };

type ExistingItems = { items: ExistingItem[] };

type ExistingItem = { id: string };

export async function verifyBackendRefactor(page: Page, anonymous: Page, info: TestInfo) {
  const session = await verifyPersistedSessionExpiry(page);

  const since = new Date().toISOString();
  const marker = `par200-secret-${randomUUID()}`;
  const evidence: RefactorEvidence[] = [];
  async function send(target: Page, path: string, method: "POST" | "GET" | "PATCH", body?: string) {
    const result = await target.evaluate(async ({ path, method, body, marker }) => {
      const csrf = method === "GET" ? undefined : await (await fetch("/api/auth/csrf", { cache: "no-store" })).json() as CSRFTokenResponse;
      const response = await fetch(`${path}?redaction=${marker}`, {
        method, cache: "no-store", headers: {
          "Content-Type": "application/json", "X-Request-ID": marker,
          ...(csrf ? { "X-CSRF-Token": csrf.token } : {}),
        }, ...(body !== undefined ? { body } : {}),
      });
      return { status: response.status, requestId: response.headers.get("X-Request-ID"), payload: await response.json() };
    }, { path, method, body, marker });
    expect(result.requestId).toBeTruthy();
    expect(result.requestId === marker).toBe(false);
    if (result.status >= 400) {
      expect(Object.keys(result.payload).sort()).toEqual(["code", "fieldErrors", "message", "requestId"]);
      expect(result.payload.requestId).toBe(result.requestId);
      expect(result.payload.fieldErrors).toEqual({});
      expect(JSON.stringify(result.payload).includes(marker)).toBe(false);
    }
    evidence.push({ requestId: result.requestId!, route: path.startsWith("/api/transactions/") ? "/api/transactions/:id" : path, status: result.status });
    return result;
  }

  const bodies = [
    "", "null", "[]", JSON.stringify(marker), "123", "true", "{", "{} {}",
    JSON.stringify({ unknown: marker }),
    "{}" + " ".repeat(16 * 1024 - 1),
    "{}" + " ".repeat(16 * 1024 - 2) + "{}",
    JSON.stringify({ password: marker.repeat(500) }),
  ];
  for (const path of ["/api/auth/sign-up", "/api/auth/login", "/api/auth/change-password"]) {
    for (const body of bodies) {
      const result = await send(path.endsWith("sign-up") ? anonymous : page, path, "POST", body);
      const oversized = Buffer.byteLength(body) > 16 * 1024;
      expect(result.status, `${path}: ${oversized ? "oversized" : "invalid"} JSON`).toBe(oversized ? 413 : 400);
      expect(result.payload.code).toBe(oversized ? "REQUEST_TOO_LARGE" : "BAD_REQUEST");
    }
  }
  expect((await anonymous.context().cookies()).some(cookie => cookie.name.endsWith("finance_session"))).toBe(false);
  const current = (await page.context().cookies()).find(cookie => cookie.name === session.name);
  expect(current?.value === session.value).toBe(true);
  expect(current?.expires).toBe(session.expires);

  const existing = await page.evaluate(async () => {
    const response = await fetch("/api/transactions?pageSize=1", { cache: "no-store" });
    if (!response.ok) throw new Error("Backend validation transaction list read failed");
    return (await response.json() as ExistingItems).items[0]?.id;
  });
  if (!existing || !/^[0-9a-f-]{36}$/.test(existing)) throw new Error("Backend validation requires an existing fixture transaction");
  expect((await send(page, `/api/transactions/${existing}`, "GET")).status).toBe(200);
  const transaction = randomUUID();
  expect((await send(page, `/api/transactions/${transaction}`, "GET")).status).toBe(404);
  expect((await send(page, `/api/transactions/${transaction}`, "PATCH", `{"unknown":"${marker}"}`)).status).toBe(400);

  const project = process.env.FT13_E2E_COMPOSE_PROJECT!;
  function docker(args: string[]) {
    const result = spawnSync("docker", args, { encoding: "utf8", timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error || result.status !== 0) throw new Error("Backend validation log inspection failed");
    return result.stdout;
  }
  const container = docker(["ps", "--filter", `label=com.docker.compose.project=${project}`, "--filter", "label=com.docker.compose.service=api-preview", "--format", "{{.ID}}"]).trim();
  expect(container).toMatch(/^[0-9a-f]{12,64}$/);
  const raw = docker(["logs", "--since", since, container]);
  expect(raw.includes(marker)).toBe(false);
  expect(raw.includes(session.value)).toBe(false);
  expect(raw.includes(transaction)).toBe(false);
  expect(raw.includes(existing)).toBe(false);
  const rows = raw.split(/\r?\n/).filter(line => line.startsWith("{")).map(line => JSON.parse(line) as Record<string, unknown>);
  for (const expected of evidence) {
    const matches = rows.filter(row => row.msg === "http_request" && row.requestId === expected.requestId);
    expect(matches).toHaveLength(1);
    const row = matches[0];
    expect(Object.keys(row).sort()).toEqual(["durationMs", "level", "msg", "requestId", "route", "status", "time"]);
    expect(row.route).toBe(expected.route);
    expect(row.status).toBe(expected.status);
    expect(typeof row.durationMs).toBe("number");
    expect(Number(row.durationMs)).toBeGreaterThanOrEqual(0);
  }
  const artifact = info.outputPath("backend-refactor-contracts.json");
  writeFileSync(artifact, JSON.stringify({ cookieMatchesPersistedExpiry: true, authInvalidBodies: bodies.length * 3, requests: evidence }, null, 2));
  await info.attach("backend-refactor-contracts", { path: artifact, contentType: "application/json" });
}

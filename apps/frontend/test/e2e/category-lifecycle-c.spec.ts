import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { z } from "zod";
import { CategoryFixture, targetSchema, type CategoryProofScope } from "./category-lifecycle-fixture";
import { runCategoryJourneys } from "./category-lifecycle-journeys";
import { runCategoryCJourneys } from "./category-lifecycle-c-journeys";

test.use({ timezoneId: "Asia/Bangkok", actionTimeout: 10_000, navigationTimeout: 30_000, trace: "off", screenshot: "off", video: "off" });
test.describe.configure({ retries: 0, mode: "serial" });

test("FT19C coordinated two-owner Category full-stack proof", async ({ page, browser }, info) => {
  test.skip(process.env.FT19C_E2E !== "1", "explicit FT19C bound Preview fixture required");
  test.setTimeout(1_200_000);
  const target = targetSchema.parse(JSON.parse(readFileSync(resolve(process.env.FT19C_TARGET_FILE ?? "missing-target"), "utf8")));
  expect(target.namespace).toBe("FT19C"); expect(info.config.workers).toBe(1); expect(info.retry).toBe(0);
  expect(info.project.use.baseURL).toBe(target.origin); expect(browser.browserType().name()).toBe("chromium");
  const resumes = [process.env.FT19C_OWNER_RESUME_FILE, process.env.FT19C_SECOND_RESUME_FILE];
  const scope: CategoryProofScope = { namespace: "FT19C", uncertainWrites: new Set(), owners: new Set(resumes.flatMap((path) => path ? [z.object({ owner: z.uuid() }).parse(JSON.parse(readFileSync(path, "utf8"))).owner] : [])) };
  let refused = 0;
  for (const wrong of [{ ...target, sourceCommit: "0".repeat(40) }, { ...target, productionInputHash: "0".repeat(64) }, { ...target, configFile: "wrong.yaml" }, { ...target, services: target.services.map((service, index) => index === 0 ? { ...service, image: `sha256:${"0".repeat(64)}` } : service) }]) { try { new CategoryFixture(wrong, scope); } catch { refused++; } }
  expect(refused).toBe(4);
  const first = new CategoryFixture(target, scope, resumes[0]), second = new CategoryFixture(target, scope, resumes[1]);
  const context = await browser.newContext({ baseURL: target.origin, ignoreHTTPSErrors: true, timezoneId: "Asia/Bangkok", serviceWorkers: "block" });
  second.contexts.add(context); const otherPage = await context.newPage();
  let failure: string | null = null, cleanup: string | null = null;
  const errors: string[] = []; for (const p of [page, otherPage]) p.on("pageerror", (error) => errors.push(error.name));
  try {
    first.record("fixture.binding-controls", { wrongCommit: true, wrongSourceHash: true, wrongConfig: true, wrongImage: true, preAuthRejections: refused }, "fixture-isolation");
    first.quota(Number(!first.resuming) + Number(!second.resuming), 4);
    await runCategoryJourneys(first, page, browser);
    await second.register(otherPage); const primary = await second.account(otherPage, "Primary", second.needsFirstAccount());
    await runCategoryCJourneys({ first, second, page, otherPage, browser, primaryAccountId: primary.id });
    expect(first.health.pageErrors).toEqual([]); expect(second.health.pageErrors).toEqual([]); expect(first.health.unexpectedConsole).toEqual([]); expect(second.health.unexpectedConsole).toEqual([]);
    first.record("TC-C10.runtime-health", { pageErrors: first.health.pageErrors.length + second.health.pageErrors.length, unexpectedConsole: first.health.unexpectedConsole.length + second.health.unexpectedConsole.length, expectedNetworkErrors: first.health.expectedNetworkErrors + second.health.expectedNetworkErrors, allOwnedPagesObserved: true });
    expect(errors).toEqual([]); await expect(page.locator("nextjs-portal")).toHaveCount(0);
    first.record("TC-C11.runner", { chromium: true, singleWorker: true, automaticCaptures: false, pageErrors: errors.length, ownedIdentities: scope.owners.size });
  } catch (error) { failure = error instanceof Error ? error.stack ?? error.message : "proof failed"; throw new Error("FT19C proof failed; local private-failure.json contains diagnostic details"); }
  finally {
    try {
      const settled = await Promise.allSettled([first.settleOwnedContexts(), second.settleOwnedContexts()]);
      if (settled.some((result) => result.status === "rejected") || scope.uncertainWrites.size > 0) {
        first.journal(); second.journal(); cleanup = "withheld-both-owners-uncertain-settlement";
      } else if (failure && process.env.FT19C_RETAIN_FAILURE === "1") { await second.retainFailure(); await first.retainFailure(); cleanup = "retained-for-resume"; }
      else { await second.cleanup(); await first.cleanup(); }
    } catch (error) { cleanup = error instanceof Error ? error.message : "cleanup failed"; }
    first.report(info, failure, cleanup); second.report(info, failure, cleanup);
    if (cleanup && !failure) throw new Error(cleanup);
  }
});

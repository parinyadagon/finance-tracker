import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { access, mkdir, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { chromium } from "@playwright/test";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const route = join(frontend, "app/transaction-response-proof");
const evidence = resolve(frontend, "../../.audit/par-223");
const next = join(frontend, "node_modules/next/dist/bin/next");
const client = `"use client";
import { useEffect, useState } from "react";
import * as contract from "@/features/transactions/api/contract";
import * as lifecycle from "@/features/transactions/api/lifecycle";
import * as originalContract from "@/test/fixtures/transaction-responses-baseline";
import * as originalLifecycle from "@/test/fixtures/transaction-delete-baseline";
import { jsonCases, directCases } from "@/tools/transaction-response-fixtures.mjs";
const production: Record<string, (value: unknown) => boolean> = { ...contract, isDeleteResponse: lifecycle.isDeleteResponse, isUndoToken: lifecycle.isUndoToken };
const baseline: Record<string, (value: unknown) => boolean> = { ...originalContract, ...originalLifecycle };
function evaluate() {
  return [...jsonCases, ...directCases()].map(({guard, name, value, accepted}) => ({guard, name, expected: accepted, baseline: baseline[guard](value), production: production[guard](value)}));
}

export default function Probe() {
  const [results, setResults] = useState("");
  const [blocked, setBlocked] = useState("");
  useEffect(() => {
    setResults(JSON.stringify(evaluate()));
    try { Function("return 1")(); setBlocked("false"); }
    catch (error) { setBlocked(String(error instanceof EvalError)); }
  }, []);
  return <><h2>Browser</h2><p>Cases: {results ? JSON.parse(results).length : 0}</p><pre style={{maxWidth: "100%", overflow: "auto", height: 160}} id="browser-results">{results}</pre><p>CSP blocks Function: <span id="eval-blocked">{blocked}</span></p></>;
}
`;
const server = `import Probe from "@/app/transaction-response-proof/probe";
import * as contract from "@/features/transactions/api/contract";
import * as lifecycle from "@/features/transactions/api/lifecycle";
import * as originalContract from "@/test/fixtures/transaction-responses-baseline";
import * as originalLifecycle from "@/test/fixtures/transaction-delete-baseline";
import { jsonCases, directCases } from "@/tools/transaction-response-fixtures.mjs";
const production: Record<string, (value: unknown) => boolean> = { ...contract, isDeleteResponse: lifecycle.isDeleteResponse, isUndoToken: lifecycle.isUndoToken };
const baseline: Record<string, (value: unknown) => boolean> = { ...originalContract, ...originalLifecycle };
function evaluate() {
  return [...jsonCases, ...directCases()].map(({guard, name, value, accepted}) => ({guard, name, expected: accepted, baseline: baseline[guard](value), production: production[guard](value)}));
}

export default function Page() {
  const results = evaluate();
  return <main><h1>PAR-223 Transaction response compatibility</h1><h2>Server</h2><p>Cases: {results.length}; mismatches: {results.filter(result => result.baseline !== result.production || result.production !== result.expected).length}</p><pre style={{maxWidth: "100%", overflow: "auto", height: 160}} id="server-results">{JSON.stringify(results)}</pre><Probe /></main>;
}
`;

async function unusedPort() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  assert(address && typeof address === "object");
  const port = address.port;
  await new Promise((resolveClose, reject) => socket.close((error) => error ? reject(error) : resolveClose()));
  return port;
}

async function proof() {
  await mkdir(evidence, { recursive: true });
  try { await access(route); throw new Error("Probe route already exists; refusing to overwrite"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  let processHandle;
  let browser;
  let processLog = "";
  await mkdir(route);
  try {
    await writeFile(join(route, "probe.tsx"), client);
    await writeFile(join(route, "page.tsx"), server);
    for (const args of [["typegen"], ["build"]]) {
      try {
        const result = execFileSync(process.execPath, [next, ...args], { cwd: frontend, encoding: "utf8", windowsHide: true });
        await writeFile(join(evidence, `par-223-proof-${args[0]}.log`), result);
      } catch (error) {
        await writeFile(join(evidence, `par-223-proof-${args[0]}.log`), `${error.stdout ?? ""}\n${error.stderr ?? ""}`);
        throw error;
      }
    }
    execFileSync(process.execPath, [join(frontend, "node_modules/typescript/bin/tsc"), "--noEmit"], { cwd: frontend, stdio: "pipe", windowsHide: true });
    const port = await unusedPort();
    const url = `http://127.0.0.1:${port}/transaction-response-proof`;
    processHandle = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: frontend, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    processHandle.stdout.on("data", (bytes) => { processLog += bytes.toString(); });
    processHandle.stderr.on("data", (bytes) => { processLog += bytes.toString(); });
    let ready = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      if (processHandle.exitCode !== null) throw new Error(`Next server exited: ${processLog}`);
      try { const response = await fetch(url, { signal: AbortSignal.timeout(1000) }); if (response.ok) { ready = true; break; } } catch {}
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    assert(ready, "Next server did not become ready");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const failures = [];
    const consoleMessages = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) consoleMessages.push({ type: message.type(), text: message.text() });
    });
    const response = await page.goto(url);
    assert(response);
    const csp = response.headers()["content-security-policy"];
    assert(csp && !csp.includes("unsafe-eval"), "unchanged production CSP must deny unsafe-eval");
    await page.waitForFunction(() => document.querySelector("#browser-results")?.textContent?.startsWith("["));
    const browserResults = JSON.parse(await page.locator("#browser-results").innerText());
    const serverResults = JSON.parse(await page.locator("#server-results").innerText());
    assert.deepEqual(failures, [], "browser execution failed");
    for (const result of [...browserResults, ...serverResults]) {
      assert.equal(result.production, result.baseline, `${result.guard}/${result.name}`);
      assert.equal(result.production, result.expected, `${result.guard}/${result.name} expected`);
    }
    assert.deepEqual(browserResults, serverResults, "engine comparison differences require explicit review");
    const evalBlocked = (await page.locator("#eval-blocked").innerText()) === "true";
    assert(evalBlocked, "CSP must actually block compilation");
    assert(consoleMessages.every(message => /Content Security Policy|unsafe-eval/.test(message.text)), "unexpected browser console error");
    const chunks = [];
    async function scan(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await scan(path);
        else if (entry.name.endsWith(".js")) {
          const bytes = await readFile(path, "utf8");
          if (bytes.includes("x-ecmascript-date-parse")) {
            assert(!bytes.includes("ajv/dist/compile") && !bytes.includes("node:fs"));
            chunks.push({ path: path.replace(frontend, ""), bytes: Buffer.byteLength(bytes) });
          }
        }
      }
    }
    await scan(join(frontend, ".next/static"));
    assert(chunks.length > 0, "real Next client graph did not include emitted production validator");
    await page.screenshot({ path: join(evidence, "par-223-browser-server.png"), fullPage: true });
    await writeFile(join(evidence, "par-223-browser-server.json"), `${JSON.stringify({ node: process.version, browser: browser.version(), csp, evalBlocked, failures, consoleMessages, count: browserResults.length, chunks, browserResults, serverResults }, null, 2)}\n`);
    console.log(`[schema proof] ${browserResults.length} fixtures matched in browser and server; CSP blocked Function; client chunks: ${chunks.length}`);
  } finally {
    try { if (browser) await browser.close(); }
    finally {
      try {
        if (processHandle && processHandle.exitCode === null) {
          const exited = once(processHandle, "exit");
          processHandle.kill();
          await exited;
        }
      } finally {
        await writeFile(join(evidence, "par-223-proof-server.log"), processLog);
        assert.equal(route, join(frontend, "app/transaction-response-proof"));
        for (const name of ["probe.tsx", "page.tsx"]) {
          try { await unlink(join(route, name)); } catch (error) { if (error.code !== "ENOENT") throw error; }
        }
        await rmdir(route);
        execFileSync(process.execPath, [next, "typegen"], { cwd: frontend, stdio: "pipe", windowsHide: true });
        execFileSync(process.execPath, [next, "build"], { cwd: frontend, stdio: "pipe", windowsHide: true });
      }
    }
  }
}

proof().catch((error) => { console.error(error); process.exitCode = 1; });

import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { access, mkdir, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { chromium } from "@playwright/test";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const route = join(frontend, "app/schema-pilot-proof");
const evidence = resolve(frontend, "../../infra/.state");
const next = join(frontend, "node_modules/next/dist/bin/next");
const authPlatform = process.argv.includes("--auth-platform");
const task = authPlatform ? "par-225" : "par-222";
const proofImports = authPlatform
  ? 'import { evaluateAuthPlatform } from "@/test/fixtures/auth-platform-validation";'
  : `import { isTransactionDetail as isTransactionDetailBaseline } from "@/test/fixtures/transaction-detail-baseline";
import { isTransactionDetail } from "@/lib/api/transaction";
import { directFixtures, jsonFixtures } from "@/tools/schema-pilot-fixtures.mjs";`;
const evaluate = authPlatform ? "evaluateAuthPlatform()" : "[...jsonFixtures, ...directFixtures()].map(({name, value}) => ({name, baseline: isTransactionDetailBaseline(value), production: isTransactionDetail(value)}))";
const client = `"use client";
import { useEffect, useState } from "react";
${proofImports}
export default function Probe() {
  const [result, setResult] = useState("");
  const [blocked, setBlocked] = useState("");
  useEffect(() => {
    setResult(JSON.stringify(${evaluate}));
    try { Function("return 1")(); setBlocked("false"); }
    catch (error) { setBlocked(String(error instanceof EvalError)); }
  }, []);
  return <><h2>Browser</h2><p>Fixtures: {result ? JSON.parse(result).length : 0}</p><pre style={{maxWidth: "100%", overflow: "auto", height: 160}} id="browser-results">{result}</pre><p>CSP blocks Function: <span id="eval-blocked">{blocked}</span></p></>;
}
`;
const server = `import Probe from "@/app/schema-pilot-proof/probe";
${proofImports}
export default function Page() {
  const results = ${evaluate};
  return <main><h1>${task} generated response compatibility</h1><h2>Server</h2><p>Fixtures: {results.length}; mismatches: {results.filter((result) => result.baseline !== result.production).length}</p><pre style={{maxWidth: "100%", overflow: "auto", height: 160}} id="server-results">{JSON.stringify(results)}</pre><Probe /></main>;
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
        await writeFile(join(evidence, `${task}-proof-${args[0]}.log`), result);
      } catch (error) {
        await writeFile(join(evidence, `${task}-proof-${args[0]}.log`), `${error.stdout ?? ""}\n${error.stderr ?? ""}`);
        throw error;
      }
    }
    execFileSync(process.execPath, [join(frontend, "node_modules/typescript/bin/tsc"), "--noEmit"], { cwd: frontend, stdio: "pipe", windowsHide: true });
    const port = await unusedPort();
    const url = `http://127.0.0.1:${port}/schema-pilot-proof`;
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
    const page = await browser.newPage();
    const failures = [];
    page.on("pageerror", (error) => failures.push(error.message));
    const response = await page.goto(url);
    assert(response);
    const csp = response.headers()["content-security-policy"];
    assert(csp && !csp.includes("unsafe-eval"), "unchanged production CSP must deny unsafe-eval");
    await page.waitForFunction(() => document.querySelector("#browser-results")?.textContent?.startsWith("["));
    const browserResults = JSON.parse(await page.locator("#browser-results").innerText());
    const serverResults = JSON.parse(await page.locator("#server-results").innerText());
    assert.deepEqual(failures, [], "browser execution failed");
    for (const result of [...browserResults, ...serverResults]) {
      assert.equal(result.production, result.baseline, result.name);
      if (authPlatform) assert.equal(result.production, result.expected, result.name);
    }
    assert.deepEqual(browserResults, serverResults, "engine comparison differences require explicit review");
    const evalBlocked = (await page.locator("#eval-blocked").innerText()) === "true";
    assert(evalBlocked, "CSP must actually block compilation");
    const chunks = [];
    async function scan(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await scan(path);
        else if (entry.name.endsWith(".js")) {
          const bytes = await readFile(path, "utf8");
          if (bytes.includes(authPlatform ? "x-ecmascript-properties" : "x-ecmascript-date-parse")) {
            assert(!bytes.includes("ajv/dist/compile") && !bytes.includes("node:fs"));
            chunks.push({ path: path.replace(frontend, ""), bytes: Buffer.byteLength(bytes) });
          }
        }
      }
    }
    await scan(join(frontend, ".next/static"));
    assert(chunks.length > 0, "real Next client graph did not include emitted production validator");
    await page.screenshot({ path: join(evidence, `${task}-browser-server.png`), fullPage: true });
    await writeFile(join(evidence, `${task}-browser-server.json`), `${JSON.stringify({ node: process.version, browser: browser.version(), csp, evalBlocked, failures, count: browserResults.length, chunks, browserResults, serverResults }, null, 2)}\n`);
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
        await writeFile(join(evidence, `${task}-proof-server.log`), processLog);
        assert.equal(route, join(frontend, "app/schema-pilot-proof"));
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

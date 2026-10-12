import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { cpus, loadavg, tmpdir, availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import ts from "typescript";
import { jsonFixtures, modeledSuccessHeavyFixtures } from "./schema-pilot-fixtures.mjs";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const evidence = resolve(frontend, "../../infra/.state");
const repetitions = 2000;
const samples = 5;
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText;

function measured(predicate, values, parse) {
  let accepted = 0;
  let rejected = 0;
  let exceptions = 0;
  let checksum = 0;
  const cpuStart = process.cpuUsage();
  const start = performance.now();
  for (let repeat = 0; repeat < repetitions; repeat++) for (const [index, value] of values.entries()) {
    try {
      const input = parse ? JSON.parse(value) : value;
      if (predicate(input)) { accepted++; checksum += index + 1; }
      else { rejected++; checksum -= index + 1; }
    } catch { exceptions++; }
  }
  const elapsedMs = performance.now() - start;
  const cpu = process.cpuUsage(cpuStart);
  return { elapsedMs, cpuMs: (cpu.user + cpu.system) / 1000, calls: repetitions * values.length, accepted, rejected, exceptions, checksum };
}

function distribution(rows) {
  const numbers = rows.map((row) => row.elapsedMs).sort((a, b) => a - b);
  return { medianMs: numbers[Math.floor(numbers.length / 2)], minMs: numbers[0], maxMs: numbers.at(-1), samples: numbers.length };
}

async function benchmark() {
  await mkdir(evidence, { recursive: true });
  const temporary = await mkdtemp(join(tmpdir(), "finance-schema-benchmark-"));
  try {
    const baselineSource = transpile(await readFile(join(frontend, "test/fixtures/transaction-detail-baseline.ts"), "utf8"));
    const validatorPath = join(frontend, "lib/api/generated/validators/transaction-detail.mjs");
    const productionSource = transpile((await readFile(join(frontend, "lib/api/transaction.ts"), "utf8")).replace('"@/lib/api/generated/validators/transaction-detail.mjs"', JSON.stringify(pathToFileURL(validatorPath).href)));
    const baselinePath = join(temporary, "baseline.mjs");
    const productionPath = join(temporary, "production.mjs");
    await writeFile(baselinePath, baselineSource);
    await writeFile(productionPath, productionSource);
    const baseline = (await import(pathToFileURL(baselinePath).href)).isTransactionDetail;
    const production = (await import(pathToFileURL(productionPath).href)).isTransactionDetail;
    const workloads = [
      { name: "modeled success-heavy Detail", fixtures: modeledSuccessHeavyFixtures.map(({ value }) => value) },
      { name: "invalid-heavy compatibility corpus", fixtures: jsonFixtures.map(({ value }) => value) },
    ];
    const rows = [];
    const corpus = [];
    for (const { name: workload, fixtures } of workloads) {
      const payloads = fixtures.map((value) => JSON.stringify(value));
      const expected = fixtures.map(baseline);
      const expectedAccepted = expected.filter(Boolean).length;
      const expectedChecksum = expected.reduce((total, accepted, index) => total + (accepted ? index + 1 : -(index + 1)), 0) * repetitions;
      assert.deepEqual(fixtures.map(production), expected);
      corpus.push({ workload, count: fixtures.length, expectedAccepted, expectedRejected: fixtures.length - expectedAccepted, expectedChecksum });
      measured(baseline, fixtures, false);
      measured(production, fixtures, false);
      for (const parse of [false, true]) for (let sample = 0; sample < samples; sample++) {
        const order = sample % 2 === 0 ? [["baseline", baseline], ["production", production]] : [["production", production], ["baseline", baseline]];
        for (const [name, predicate] of order) {
          const result = measured(predicate, parse ? payloads : fixtures, parse);
          assert.equal(result.accepted, repetitions * expectedAccepted);
          assert.equal(result.rejected, repetitions * (fixtures.length - expectedAccepted));
          assert.equal(result.checksum, expectedChecksum);
          assert.equal(result.exceptions, 0);
          rows.push({ workload, region: parse ? "JSON.parse + predicate" : "predicate only", sample, name, ...result });
        }
      }
    }
    const cold = [];
    for (let sample = 0; sample < samples; sample++) for (const name of sample % 2 === 0 ? ["baseline", "production"] : ["production", "baseline"]) {
      const path = name === "baseline" ? baselinePath : productionPath;
      const code = `const start=performance.now();const m=await import(${JSON.stringify(pathToFileURL(path).href)});const elapsedMs=performance.now()-start;console.log(JSON.stringify({elapsedMs,exports:Object.keys(m)}));`;
      const result = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", windowsHide: true }));
      assert(result.exports.includes("isTransactionDetail"));
      cold.push({ name, sample, ...result });
    }
    const rawValidator = await readFile(validatorPath);
    const summarize = (workload, region, name) => distribution(rows.filter((row) => row.workload === workload && row.region === region && row.name === name));
    const report = {
      claim: "Local single-thread micro measurement only; no end-to-end speedup or production adoption conclusion.",
      runtime: { node: process.version, platform: process.platform, cpu: cpus()[0].model, logicalCPUs: cpus().length, availableParallelism: availableParallelism(), loadavg: loadavg(), loadavgLimitation: process.platform === "win32" ? "Windows loadavg is unsupported; alternating runs share machine noise." : null },
      fixtures: { corpus, repetitions, samplesPerSidePerRegion: samples },
      timedRegions: { predicate: "Frozen original guard or public production boundary on the same already parsed objects; includes boolean checksum counters.", parse: "JSON.parse inside the timed loop then the same predicate and counters.", cold: "Fresh Node process, only dynamic import interval timed; process startup and TypeScript transpilation excluded." },
      rows,
      summary: Object.fromEntries(workloads.map(({ name: workload }) => [workload, Object.fromEntries(["predicate only", "JSON.parse + predicate"].map((region) => [region, { baseline: summarize(workload, region, "baseline"), production: summarize(workload, region, "production") }]))])),
      cold,
      coldSummary: { baseline: distribution(cold.filter((row) => row.name === "baseline")), production: distribution(cold.filter((row) => row.name === "production")) },
      emittedSizes: { baselineTranspiled: { raw: Buffer.byteLength(baselineSource), gzip: gzipSync(baselineSource).length }, productionBoundaryTranspiled: { raw: Buffer.byteLength(productionSource), gzip: gzipSync(productionSource).length }, validator: { raw: rawValidator.length, gzip: gzipSync(rawValidator).length } },
      limitations: "No network, HTTP, DB, hydration, UI or real production workload; compatibility corpus weights rejection paths heavily and is reported separately from a modeled 95% valid Detail workload. The modeled distribution is not observed production traffic. Output-size data are module bytes, not a controlled incremental production bundle delta. Same process JIT/caches shared; alternating order and five runs reduce, but do not eliminate noise. Browser engine numbers not measured.",
    };
    await writeFile(join(evidence, "par-222-overhead.json"), `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({ fixtures: report.fixtures, summary: report.summary, coldSummary: report.coldSummary, emittedSizes: report.emittedSizes }, null, 2));
  } finally {
    assert.equal(dirname(temporary), tmpdir());
    assert(temporary.startsWith(join(tmpdir(), "finance-schema-benchmark-")));
    await rm(temporary, { recursive: true, force: true });
  }
}

benchmark().catch((error) => { console.error(error); process.exitCode = 1; });

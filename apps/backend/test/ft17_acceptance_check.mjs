import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { sourceBinding } from "./ft17_source_binding.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const catalogPath = resolve(root, "apps/backend/test/ft17-acceptance-catalog.json");
const statuses = new Set(["passed", "failed", "skipped", "not-run", "inconclusive"]);
const proofKinds = new Set(["unit", "component", "schema-contract", "postgresql", "http-postgresql-session-stub", "controlled-repository-fault", "actual-db-commit-failure", "controlled-clock-postgresql", "https-api-db", "https-browser", "controlled-delivery-loss", "controlled-ui-response", "fixture-isolation", "aggregate-check"]);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const parse = (path) => {try{return JSON.parse(readFileSync(path,"utf8"));}catch{throw new Error("FT17 proof refused: unreadable JSON artifact");}};
const fail = (message) => { throw new Error(`FT17 proof refused: ${message}`); };
const requireFact = (condition, message) => { if (!condition) fail(message); };
const unique = (items, key, message) => { requireFact(new Set(items.map(key)).size === items.length, message); };
const exactFields=(value,fields)=>requireFact(value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).every((key)=>fields.includes(key)),"non-allowlisted envelope/receipt field");
const git = (args, cwd = root) => { const run = spawnSync("git", args, { cwd, encoding: "utf8" }); requireFact(run.status === 0, "git observation failed"); return run.stdout.trim(); };

function pngContent(buffer) {
  requireFact(buffer.length>32&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),"invalid PNG signature");
  let offset=8,width=0,height=0,channels=0,ended=false;const image=[];
  const crc=(bytes)=>{let value=0xffffffff;for(const byte of bytes){value^=byte;for(let bit=0;bit<8;bit++)value=(value>>>1)^((value&1)?0xedb88320:0);}return (value^0xffffffff)>>>0;};
  while(offset<buffer.length){requireFact(offset+12<=buffer.length,"truncated PNG chunk");const length=buffer.readUInt32BE(offset),end=offset+12+length;requireFact(end<=buffer.length,"invalid PNG chunk length");const type=buffer.toString("ascii",offset+4,offset+8),data=buffer.subarray(offset+8,offset+8+length);requireFact(crc(buffer.subarray(offset+4,offset+8+length))===buffer.readUInt32BE(offset+8+length),"PNG CRC mismatch");
    if(type==="IHDR"){requireFact(offset===8&&length===13,"invalid PNG header");width=data.readUInt32BE(0);height=data.readUInt32BE(4);channels=data[9]===2?3:data[9]===6?4:0;requireFact(width>=200&&width<=1600&&height>=100&&height<=10000&&data[8]===8&&channels&&data[10]===0&&data[11]===0&&data[12]===0,"unsupported capture PNG header");}
    else if(type==="IDAT"){requireFact(width>0&&!ended,"PNG image before header");image.push(data);}
    else if(type==="IEND"){requireFact(length===0&&end===buffer.length&&image.length>0,"invalid PNG ending");ended=true;}
    else fail("non-allowlisted PNG metadata chunk");offset=end;
  }
  requireFact(ended,"PNG ending missing");const stride=1+width*channels;let decoded;try{const compressed=Buffer.concat(image),inflated=inflateSync(compressed,{maxOutputLength:stride*height,info:true});requireFact(inflated.engine.bytesWritten===compressed.length,"trailing PNG compressed input");decoded=inflated.buffer;}catch{fail("invalid PNG compressed content");}requireFact(decoded.length===stride*height,"PNG pixel content size mismatch");for(let row=0;row<height;row++)requireFact(decoded[row*stride]<=4,"invalid PNG filter");
}

function artifactContent(base,file) {
  requireFact(/\.(json|png)$/.test(file.path),"non-allowlisted artifact extension");const path=safeArtifact(base,file.path),bytes=readFileSync(path);requireFact(digest(bytes)===file.sha256,"artifact hash mismatch");if(file.path.endsWith(".json"))scanSafe(parse(path));else pngContent(bytes);return path;
}

export function safeArtifact(base, path) {
  requireFact(typeof path === "string" && path.length > 0 && !isAbsolute(path) && !path.includes(":") && !path.includes("\0") && !path.includes("\\") && !path.split("/").some((part) => ["..", ".", ""].includes(part)), "unsafe artifact path");
  const absolute = resolve(base, path);
  let canonical, boundary;
  try { canonical = realpathSync(absolute); boundary = realpathSync(base) + sep; } catch { fail("artifact is missing"); }
  requireFact(canonical.startsWith(boundary), "artifact escapes export root");
  return absolute;
}

export function validateCatalog(catalog) {
  requireFact(catalog.schemaVersion === 1 && Array.isArray(catalog.cases) && Array.isArray(catalog.checks) && Array.isArray(catalog.acceptance), "catalog shape");
  const expected = [...Array.from({ length: 22 }, (_, i) => `A-T${String(i + 1).padStart(2, "0")}`), ...["B", "C"].flatMap((prefix) => Array.from({ length: 16 }, (_, i) => `${prefix}-T${String(i + 1).padStart(2, "0")}`))];
  requireFact(catalog.cases.length === 54 && expected.every((id) => catalog.cases.some((row) => row.id === id)), "canonical 54 cases");
  unique(catalog.cases, (row) => row.id, "duplicate case ID");
  unique(catalog.checks, (row) => row.id, "duplicate check ID");
  const checks = new Map(catalog.checks.map((row) => [row.id, row]));
  for (const check of checks.values()) requireFact(proofKinds.has(check.proofKind) && typeof check.source === "string" && typeof check.test === "string" && check.test.length > 0 && (check.source.startsWith("apps/") || check.source === "infra/app.sh"), "finite source/test/proof binding");
  for (const row of catalog.cases) {
    requireFact(typeof row.scenario === "string" && row.scenario.length > 0 && row.clauses.length > 0, "case without wording or clauses");
    unique(row.clauses, (clause) => clause.id, "duplicate clause ID");
    for (const clause of row.clauses) {
      requireFact(typeof clause.text === "string" && clause.checks.length > 0 && clause.checks.every((id) => checks.has(id)), "unmapped required clause");
      if (row.id !== "C-T15") requireFact(clause.checks.every((id) => checks.get(id).proofKind !== "aggregate-check"), "broad package PASS cannot satisfy financial clauses");
    }
  }
  requireFact(catalog.acceptance.length === 7 && catalog.acceptance.every((row, index) => row.id === `AC${index + 1}`), "seven distinct acceptance criteria");
  return checks;
}

function scanSafe(value) {
  const text = JSON.stringify(value);
  requireFact(!/(?:PRIVATE_SENTINEL|SECRET_SENTINEL|Bearer\s|\$argon2|postgres:\/\/|finance_session|undoToken|idempotency-key|private-manifest|password|csrfToken|storageState|[A-Z]:\\\\Users\\\\)/i.test(text), "private material in export");
  const forbidden=new Set(["key","body","payload","credentials","session","token","idempotencyKey","requestHeaders","requestHash","owner","accounts","entries","claims"]);
  const allowed=new Set("schemaVersion sourceCommit codeInputHash files path sha256 runs id envelope runner sourceTree sourceTreeClean codeInputHashStart codeInputHashEnd command workingDirectory startedAt endedAt exitCode status receipts privateOutputIncluded runId proofKind source test executed runtimeSourceCommit productionInputHash origin checks primaryErrorHash cleanupErrorHash ownerAcceptance browser deviceScope unsupported facts limitations events actors allNamedPassed allNamedSkipped allNamedFailed package elapsed writerPID readerPID schemaAccounts blocked ungranted assertions frontendProductionLogicChanged technicalStatus counts A B C total passed rows scenario clauses text artifact acceptance externalEvidenceStatus externalArchiveVerification mergeAuthorized privateMaterialIncluded".split(" "));
  const factKeys=new Set("activeOwnerSelection requiredFocus noOverflow focusVisible dockClear noOverlay width theme singleLogicalRow categoryNull version reload independentOracle negativeWarning actualPostCommit sameKey sameBody sameResult backForward doubleSubmitFenced immutableReplay resourceSQLNull uiNoFakeId currentDiffers noRow noUsageMarker finalizedSQLNull openingStillEditable beforeEqualAfter priorBothSigns bothTransferDirections deletedExcluded asOfTarget microseconds actualInt64Bounds zeroAndNegative malformedPrecisionRejected unicode500Accepted501Rejected trackingBangkokMidnight liveNearFarFuture invalidZeroDelta sameKeyBodyTwice oneMutation changedBody409 noChangedBodyDelta oneWinnerOne409 latestVersion immutableFinancialFields exactVersionIncrement forbiddenFields conversionRejected originalReplay savedIdentity noFinancialControls losingDraftRetained explicitLatestChoice keyboardSave bothSigns ordinaryAdditiveUndoAfterNewReconciliation exactVersions keyboardDeleteUndo originalReplayAfterEveryStage actualTenSecondExpiry undo410 actualWorkerPhysicalPurge metadataReplayAfterPurge adjustmentFirstUse openingLocked trackingLocked markerSurvivesDeleteAndPurge noOpControlEditable signReasonExact fullList recent typeFilter search detail incomeExpenseExcluded positiveAndNegativeSigns reasonSearch archivedListAndFilterLabels archivedDetailFlag actualCommittedSave controlledGet503 readsOnlyRepair keyboardRecovery noDuplicateMutation actualCommit documentReloadClearsMemory noAutomaticPost beforeUnloadObserved invalidDuplicateNeverFallsBack foreignGetPatchDelete foreignAccountsBothDirections csrfDenied bothOwnerSnapshotsUnchanged actualCommitBeforeLogout differentOwnerSession oldDraftReceiptCleared lateResponseIgnored anonymous401 bothPersistentStoresEmpty nonMarkerFinancialNegativeControlRefused financialStorageAbsent automaticCaptureDisabled actualAccountCommitBeforeBind actualCreatedAndNoopCommitBeforeBind exactRequestHashAndRows wrongTupleExtraResourceClaimRefused declaredBeforeSubmit incorrectOutgoingMicrosecondRejected disagreement apiForwarded ledgerAndClaimsUnchanged passes empty unchanged baselineWorkerEligibleRemovals wrongSourceHashImageConfigRefused explicitRuntimeTuple".split(" "));
  for(const key of ["execution","checkpoints","runnerRunId","nonceHash","driverRunId","expected","skipped","unexpected","flaky","reportSha256"])allowed.add(key);
  for(const key of ["actualSqlAmountMismatchRefused","amountAccountTimeCategoryVersionDeletedRefused","refusalLeavesManifestAndIntentUnchanged"])factKeys.add(key);
  const visit=(item,inFacts=false)=>{if(!item||typeof item!=="object")return;if(Array.isArray(item)){for(const child of item)visit(child,inFacts);return;}for(const [key,child]of Object.entries(item)){requireFact(!forbidden.has(key),"private field in export");requireFact((inFacts?factKeys:allowed).has(key),"non-allowlisted export field");if(key==="facts")requireFact(child&&typeof child==="object"&&!Array.isArray(child),"unsafe exported facts shape");if(key==="ownerAcceptance")requireFact(child==="manual_pending","automatic human acceptance refused");if(key==="mergeAuthorized"||key==="privateOutputIncluded"||key==="privateMaterialIncluded")requireFact(child===false,"unsafe export authority/material flag");if(key==="externalEvidenceStatus"||key==="externalArchiveVerification")requireFact(child==="external_pending","automatic external delivery acceptance refused");if(inFacts)requireFact(typeof child==="boolean"||typeof child==="number"&&Number.isFinite(child)||key==="theme"&&["light","dark"].includes(child)||key==="disagreement"&&child==="declared-ui-instant","unsafe exported fact");visit(child,key==="facts");}};visit(value);
}

export function auditExport(index,exportRoot) {
  requireFact(index.schemaVersion===1&&Array.isArray(index.files),"export inventory shape");scanSafe(index);unique(index.files,(file)=>file.path,"duplicate artifact path");
  for(const file of index.files)artifactContent(exportRoot,file);
  return {status:"passed",files:index.files.length,privateMaterialIncluded:false};
}

export function browserExecution(report,expected) {
  requireFact(report.stats?.expected===1&&report.stats.skipped===0&&report.stats.unexpected===0&&report.stats.flaky===0&&Array.isArray(report.errors)&&report.errors.length===0,"Playwright must execute exactly one passing test with zero skips/errors");
  const specs=[];const visit=(suite)=>{specs.push(...(suite.specs??[]));for(const child of suite.suites??[])visit(child);};for(const suite of report.suites??[])visit(suite);
  requireFact(specs.length===1&&specs[0].file==="reconciliation-full-stack.spec.ts"&&specs[0].title==="FT17C owned HTTPS API PostgreSQL and browser proof"&&specs[0].ok===true,"wrong executed Playwright spec");
  const tests=specs[0].tests;requireFact(tests?.length===1&&tests[0].expectedStatus==="passed"&&tests[0].status==="expected"&&tests[0].results?.length===1,"Playwright result is skipped/retried or incomplete");
  const result=tests[0].results[0];requireFact(result.status==="passed"&&result.retry===0&&result.errors?.length===0&&Date.parse(result.startTime)>=Date.parse(expected.startedAt)&&Date.parse(result.startTime)+result.duration<=Date.parse(expected.endedAt),"Playwright execution is stale or unsuccessful");
  const attachment=result.attachments?.filter((attachment)=>attachment.name==="ft17c-safe-checkpoints"&&attachment.contentType==="application/json");requireFact(attachment?.length===1&&typeof attachment[0].path==="string","current executed test checkpoint attachment missing");
  return {attachment:attachment[0].path,testStartedAt:result.startTime,testEndedAt:new Date(Date.parse(result.startTime)+result.duration).toISOString()};
}

export function correlateBrowserCheckpoint(receipt,expected) {
  requireFact(receipt.runnerRunId===expected.runId&&receipt.runnerNonce===expected.nonce&&receipt.sourceCommit===expected.sourceCommit&&receipt.sourceTree===expected.sourceTree&&receipt.runtimeSourceCommit===expected.sourceCommit,"browser nonce/run/source correlation mismatch");
  requireFact(Date.parse(receipt.startedAt)>=Date.parse(expected.testStartedAt)&&Date.parse(receipt.startedAt)<=Date.parse(expected.testEndedAt)&&receipt.primaryErrorHash===null&&receipt.cleanupErrorHash===null&&receipt.ownerAcceptance==="manual_pending","browser checkpoint stale or failed");
  requireFact(/^[0-9a-f-]{36}$/.test(receipt.runId),"invalid fixture run identity");
}

export function compileProof({ catalog, index, exportRoot, sourceCommit, sourceTree, codeHash }) {
  const definitions = validateCatalog(catalog);
  requireFact(index.schemaVersion === 1 && index.sourceCommit === sourceCommit && index.codeInputHash === codeHash, "stale or wrong source revision");
  requireFact(/^[0-9a-f]{40}$/.test(sourceTree),"source tree binding missing");
  exactFields(index,["schemaVersion","sourceCommit","sourceTree","codeInputHash","files","runs"]);
  requireFact(Array.isArray(index.files) && Array.isArray(index.runs) && index.files.length > 0 && index.runs.length > 0, "empty export index");
  scanSafe(index);
  unique(index.files, (file) => file.path, "duplicate artifact path");
  unique(index.runs, (run) => run.id, "duplicate run ID");
  const files = new Map(index.files.map((file) => [file.path, file]));
  for (const file of files.values()) {
    requireFact(/^[0-9a-f]{64}$/.test(file.sha256), "invalid artifact hash");
    artifactContent(exportRoot,file);
  }
  const receipts = new Map();
  for (const run of index.runs) {
    requireFact(files.has(run.envelope), "missing run envelope");
    const envelope = parse(safeArtifact(exportRoot, run.envelope));
    exactFields(envelope,["schemaVersion","id","runner","sourceCommit","sourceTree","sourceTreeClean","codeInputHashStart","codeInputHashEnd","command","workingDirectory","startedAt","endedAt","exitCode","status","receipts","privateOutputIncluded","execution","checkpoints"]);
    requireFact(envelope.schemaVersion === 1 && envelope.id === run.id && envelope.sourceCommit === sourceCommit && envelope.sourceTree===sourceTree && envelope.codeInputHashStart === codeHash && envelope.codeInputHashEnd === codeHash && envelope.sourceTreeClean && envelope.exitCode === 0 && envelope.status === "passed", "run source, cleanliness, exit or status mismatch");
    requireFact(Date.parse(envelope.startedAt) <= Date.parse(envelope.endedAt) && envelope.command.length > 0, "run timing or command missing");
    if(envelope.runner==="browser") {requireFact(files.has(envelope.execution)&&files.has(envelope.checkpoints),"executed browser correlation artifacts missing");const execution=parse(safeArtifact(exportRoot,envelope.execution)),checkpoint=parse(safeArtifact(exportRoot,envelope.checkpoints));requireFact(execution.runId===run.id&&execution.sourceCommit===sourceCommit&&execution.sourceTree===sourceTree&&execution.executed===true&&execution.expected===1&&execution.skipped===0&&execution.unexpected===0&&execution.flaky===0&&/^[0-9a-f]{64}$/.test(execution.nonceHash)&&checkpoint.runnerRunId===run.id&&checkpoint.runId===execution.driverRunId&&checkpoint.nonceHash===execution.nonceHash&&checkpoint.sourceCommit===sourceCommit&&checkpoint.sourceTree===sourceTree,"offline browser execution/checkpoint correlation mismatch");}
    requireFact(files.has(envelope.receipts), "missing receipt artifact");
    const data = parse(safeArtifact(exportRoot, envelope.receipts));
    exactFields(data,["schemaVersion","runId","checks"]);
    requireFact(data.schemaVersion === 1 && data.runId === run.id && Array.isArray(data.checks), "receipt envelope mismatch");
    unique(data.checks, (check) => check.id, "duplicate receipt check ID");
    for (const check of data.checks) {
      exactFields(check,["id","proofKind","source","test","sourceCommit","runId","command","status","executed"]);
      const definition = definitions.get(check.id);
      requireFact(definition && check.proofKind === definition.proofKind && check.source === definition.source && check.test === definition.test && check.sourceCommit === sourceCommit && check.runId === run.id && check.command === envelope.command && statuses.has(check.status), "unknown or incompatible check binding");
      requireFact(check.status === "passed" && check.executed === true, "required check did not execute successfully");
      requireFact(definition.runner === envelope.runner && definition.command === envelope.command, "runner command/source binding mismatch");
      requireFact(!receipts.has(check.id), "conflicting or duplicate current check");
      receipts.set(check.id, { ...check, artifact: envelope.receipts });
    }
  }
  const rows = catalog.cases.map((row) => {
    const clauses = row.clauses.map((clause) => ({ id: clause.id, text: clause.text, status: clause.checks.every((id) => receipts.has(id)) ? "passed" : "not-run", checks: clause.checks.map((id) => receipts.get(id) ? { id, proofKind: receipts.get(id).proofKind, artifact: receipts.get(id).artifact } : { id, status: "not-run" }) }));
    return { id: row.id, scenario: row.scenario, status: clauses.every((clause) => clause.status === "passed") ? "passed" : "not-run", clauses };
  });
  const missing = rows.flatMap((row) => row.clauses.filter((clause) => clause.status !== "passed").map((clause) => `${row.id}/${clause.id}`));
  requireFact(missing.length === 0, `missing exact clauses ${missing.join(",")}`);
  return { schemaVersion: 1, sourceCommit, codeInputHash: codeHash, technicalStatus: "ready-for-independent-review", counts: { A: 22, B: 16, C: 16, total: 54, passed: 54 }, rows:rows.map((row)=>row.id==="C-T16"?{...row,externalEvidenceStatus:"external_pending"}:row), acceptance: catalog.acceptance.map((criterion) => ({ ...criterion, status: criterion.id === "AC6" ? "manual_pending" : criterion.id === "AC5" ? "external_pending" : criterion.id === "AC7" ? "external_workflow_pending" : criterion.id === "AC4" ? "delivery_pending" : "technical_passed" })), ownerAcceptance: "manual_pending", externalArchiveVerification: "external_pending", mergeAuthorized: false };
}

function codeBinding() {
  return sourceBinding(root, false);
}

function writeSafe(exportRoot, path, value, index) {
  scanSafe(value); mkdirSync(dirname(resolve(exportRoot, path)), { recursive: true }); const content = JSON.stringify(value, null, 2) + "\n";
  writeFileSync(resolve(exportRoot, path), content); index.files.push({ path, sha256: digest(content) });
}

function exactReceipts(kind, result, inputPath, catalog, runId, sourceCommit, command, startedAt,endedAt) {
  const checks = [];
  const add = (definition, status = "passed") => checks.push({ id: definition.id, proofKind: definition.proofKind, source: definition.source, test: definition.test, sourceCommit, runId, command, status, executed: true });
  if (kind === "go") {
    const events = result.stdout.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    requireFact(events.every((event) => event.Action!=="fail" && (event.Action!=="skip"||!event.Test&&events.some((output)=>output.Package===event.Package&&output.Action==="output"&&output.Output.includes("[no test files]")))), "Go failure or unexpected skip");
    for (const definition of catalog.checks.filter((check) => check.runner === "go")) {
      const execution = events.filter((event) => event.Package === definition.package && event.Test === definition.test);
      if (execution.some((event) => event.Action === "run") && execution.some((event) => event.Action === "pass")) add(definition);
    }
    requireFact(checks.length > 0, "no mapped exact Go events");
  } else if (kind === "vitest") {
    requireFact(inputPath && existsSync(inputPath), "Vitest JSON result missing");
    const report = parse(inputPath); requireFact(report.success === true && report.numPendingTests === 0 && report.numFailedTests === 0 && typeof report.startTime==="number"&&report.startTime>=Date.parse(startedAt)&&report.startTime<=Date.parse(endedAt), "Vitest failure, skip or stale result");
    for (const definition of catalog.checks.filter((check) => check.runner === "vitest")) {
      const file = report.testResults.find((file) => file.name.replaceAll("\\", "/").endsWith(definition.source));
      const assertion = file?.assertionResults.find((test) => test.title === definition.test);
      if (assertion) { requireFact(assertion.status === "passed", "mapped Vitest assertion not passed"); add(definition); }
    }
    requireFact(checks.length > 0, "no mapped exact Vitest assertions");
  } else if (kind === "browser") {
    requireFact(inputPath && existsSync(inputPath), "browser checkpoint result missing");
    const receipt = parse(inputPath); requireFact(receipt.sourceCommit === sourceCommit && receipt.runtimeSourceCommit===sourceCommit && Date.parse(receipt.startedAt)>=Date.parse(startedAt)&&Date.parse(receipt.startedAt)<=Date.now() && !receipt.primaryErrorHash && !receipt.cleanupErrorHash && receipt.ownerAcceptance === "manual_pending", "browser run not current or failed");
    for (const check of receipt.checks) {
      const definition = catalog.checks.find((item) => item.id === check.id); requireFact(definition && definition.runner === "browser" && definition.source === check.source && definition.proofKind === check.proofKind && check.status === "passed", "unknown browser checkpoint"); add(definition);
    }
    requireFact(checks.length > 0, "empty browser proof");
  } else if(kind==="compiler") {
    const definitions=catalog.checks.filter((check)=>check.runner===kind);
    requireFact(/# pass 4\b/.test(result.stdout)&&/# fail 0\b/.test(result.stdout)&&/# skipped 0\b/.test(result.stdout),"compiler controls incomplete");
    for(const definition of definitions){requireFact(command===definition.command&&result.stdout.split(/\r?\n/).some((line)=>/^ok \d+ - /.test(line)&&line.slice(line.indexOf(" - ")+3)===definition.test),"exact compiler test not executed");add(definition);}
  } else {
    const definition = catalog.checks.find((check) => check.runner === kind); requireFact(definition, "unknown runner");
    requireFact(command === definition.command, "aggregate/contract command binding");
    if (kind === "contract") { const resultReceipt = JSON.parse(result.stdout.trim()); requireFact(resultReceipt.status === "passed" && resultReceipt.assertions === definition.expectedAssertions, "contract check incomplete"); }
    if(kind==="export-scan")requireFact(JSON.parse(result.stdout).status==="passed","local export scan incomplete");
    if(kind==="full")requireFact(!result.stdout.includes("PAUSED / NOT RUN"),"local full check paused required runtime tests");
    add(definition);
  }
  requireFact(Date.parse(startedAt) <= Date.now(), "invalid run start");
  return { schemaVersion: 1, runId, checks };
}

function option(args, name) {
  const at = args.indexOf(name); if (at < 0) return undefined; requireFact(args[at + 1], `missing ${name}`); return args[at + 1];
}

function runCommand(args) {
  const marker = args.indexOf("--"); requireFact(marker >= 0, "run needs command after --");
  const commandArgs = args.slice(marker + 1), kind = option(args, "--kind"), exportRoot = resolve(option(args, "--export") ?? resolve(root, ".audit/par235/export"));
  const expectedDirectory=kind==="full"?root:["browser","vitest"].includes(kind)?resolve(root,"apps/frontend"):resolve(root,"apps/backend");requireFact(realpathSync(process.cwd())===realpathSync(expectedDirectory),"canonical runner working directory mismatch");
  let inputPath=option(args,"--input");
  if(kind==="vitest") {const output=commandArgs.find((argument)=>argument.startsWith("--outputFile="));requireFact(inputPath&&output&&resolve(inputPath)===resolve(output.slice("--outputFile=".length))&&!existsSync(resolve(inputPath)),"Vitest must write a new uniquely named matching input result");}
  requireFact(commandArgs.length > 0, "empty run command");
  const catalog = parse(catalogPath); validateCatalog(catalog);
  const sourceCommit = git(["rev-parse", "HEAD"]), tree = git(["rev-parse", "HEAD^{tree}"]), codeHash = codeBinding(), clean = git(["status", "--porcelain"]) === "";
  requireFact(clean, "authoritative run requires clean source");
  const id = randomUUID(), startedAt = new Date().toISOString(), command = commandArgs.map((argument,index) => argument.startsWith("--outputFile=") ? "--outputFile=<result>" : commandArgs[index-1]==="--export"?"<export>":argument).join(" ");
  const expectedCommands = new Set(catalog.checks.filter((check) => check.runner === kind).map((check) => check.command));
  requireFact(expectedCommands.size === 1 && expectedCommands.has(command), "run command is outside the canonical catalog");
  const privateRoot = resolve(root, ".audit/par235/private-runs", id); mkdirSync(privateRoot, { recursive: true });
  const nonce=randomUUID().replaceAll("-","")+randomUUID().replaceAll("-",""),machinePath=resolve(privateRoot,"playwright-machine.json");
  const childEnvironment=kind==="browser"?{...process.env,FT17C_RUN_NONCE:nonce,FT17C_RUN_ID:id,PLAYWRIGHT_JSON_OUTPUT_FILE:machinePath}:process.env;
  const result = spawnSync(commandArgs[0], commandArgs.slice(1), { cwd: process.cwd(), encoding: "utf8", env: childEnvironment, maxBuffer: 64 * 1024 * 1024, shell: process.platform === "win32" && /\.(cmd|bat)$/.test(commandArgs[0]) });
  const endedAt = new Date().toISOString(), exitCode = result.status ?? -1;
  writeFileSync(resolve(privateRoot, "stdout.log"), result.stdout ?? "", { mode: 0o600 }); writeFileSync(resolve(privateRoot, "stderr.log"), result.stderr ?? "", { mode: 0o600 });
  requireFact(exitCode === 0 && !result.error, `command failed, private run ${id}`);
  let browserSummary;
  if (kind === "browser") {
    requireFact(existsSync(machinePath),"actual Playwright machine result missing");const execution=browserExecution(parse(machinePath),{startedAt,endedAt});
    const attachment=realpathSync(execution.attachment);requireFact(attachment.startsWith(realpathSync(resolve(root,"apps/frontend/test-results"))+sep),"executed attachment outside owned test output");if(inputPath)requireFact(realpathSync(resolve(inputPath))===attachment,"external browser input cannot replace executed test attachment");
    const checkpoint=parse(attachment);correlateBrowserCheckpoint(checkpoint,{runId:id,nonce,sourceCommit,sourceTree:tree,...execution});const original=resolve(root,".audit/par235/runs",checkpoint.runId,"safe-checkpoints.json");requireFact(digest(readFileSync(original))===digest(readFileSync(attachment)),"executed attachment differs from owned current checkpoint");inputPath=original;
    browserSummary={schemaVersion:1,runId:id,sourceCommit,sourceTree:tree,driverRunId:checkpoint.runId,nonceHash:digest(nonce),expected:1,skipped:0,unexpected:0,flaky:0,executed:true,source:"apps/frontend/test/e2e/reconciliation-full-stack.spec.ts",test:"FT17C owned HTTPS API PostgreSQL and browser proof",reportSha256:digest(readFileSync(machinePath))};
  }
  const receipts = exactReceipts(kind, result, inputPath ? resolve(inputPath) : undefined, catalog, id, sourceCommit, command, startedAt,endedAt);
  const indexPath = resolve(exportRoot, "export-index.json"); const index = existsSync(indexPath) ? parse(indexPath) : { schemaVersion: 1, sourceCommit, codeInputHash: codeHash, files: [], runs: [] };
  requireFact(index.sourceCommit === sourceCommit && index.codeInputHash === codeHash, "do not append stale source export");
  const receiptsPath = `runs/${id}/receipts.json`, envelopePath = `runs/${id}/envelope.json`;
  writeSafe(exportRoot, receiptsPath, receipts, index);
  if(kind==="go") {
    const events=result.stdout.split(/\r?\n/).filter(Boolean).map((line)=>JSON.parse(line));
    const mapped=new Set(catalog.checks.filter((check)=>check.runner==="go").map((check)=>`${check.package}\0${check.test}`));
    const exact=events.filter((event)=>mapped.has(`${event.Package}\0${event.Test}`)&&["run","pass","skip","fail"].includes(event.Action)).map((event)=>({test:event.Test,package:event.Package,status:event.Action,elapsed:event.Elapsed??0}));
    const actors=events.flatMap((event)=>{const match=/FT17C actor evidence writerPID=(\d+) readerPID=(\d+) schemaAccounts=true blocked=true ungranted=true/.exec(event.Output??"");return match?[{test:event.Test,writerPID:Number(match[1]),readerPID:Number(match[2]),schemaAccounts:true,blocked:true,ungranted:true}]:[];});
    writeSafe(exportRoot,`runs/${id}/exact-go-events.json`,{schemaVersion:1,runId:id,sourceCommit,allNamedPassed:events.filter((event)=>event.Test&&event.Action==="pass").length,allNamedSkipped:0,allNamedFailed:0,events:exact,actors},index);
  }
  if(kind==="contract")writeSafe(exportRoot,`runs/${id}/contract-result.json`,JSON.parse(result.stdout.trim()),index);
  if(kind==="browser"&&inputPath) {
    const {runnerNonce,...checkpoints}=parse(resolve(inputPath));writeSafe(exportRoot,`runs/${id}/browser-checkpoints.json`,{...checkpoints,nonceHash:digest(runnerNonce)},index);writeSafe(exportRoot,`runs/${id}/browser-execution.json`,browserSummary,index);
    const screenshots=resolve(dirname(resolve(inputPath)),"screenshots");
    const captures=readdirSync(screenshots);requireFact(captures.length===16,"all sixteen declared viewport captures are required");
    for(const filename of captures) {requireFact(/^(form|reason-conflict)-(320|390|768|1440)-(light|dark)\.png$/.test(filename),"unexpected capture export");const path=`runs/${id}/screenshots/${filename}`;mkdirSync(dirname(resolve(exportRoot,path)),{recursive:true});copyFileSync(resolve(screenshots,filename),resolve(exportRoot,path));index.files.push({path,sha256:digest(readFileSync(resolve(exportRoot,path))),proofKind:"https-browser",sourceCommit,runId:id});}
  }
  writeSafe(exportRoot, envelopePath, { schemaVersion: 1, id, runner:kind, sourceCommit, sourceTree: tree, sourceTreeClean: clean, codeInputHashStart: codeHash, codeInputHashEnd: codeBinding(), command, workingDirectory: relative(root, process.cwd()).replaceAll("\\", "/") || ".", startedAt, endedAt, exitCode, status: "passed", receipts: receiptsPath, privateOutputIncluded: false,...(kind==="browser"?{execution:`runs/${id}/browser-execution.json`,checkpoints:`runs/${id}/browser-checkpoints.json`}:{}) }, index);
  index.runs.push({ id, envelope: envelopePath }); writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");
  process.stdout.write(JSON.stringify({ runId: id, exitCode, mappedChecks: receipts.checks.length, index: relative(root, indexPath).replaceAll("\\", "/") }) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, ...args] = process.argv.slice(2);
    if (mode === "run") runCommand(args);
    else if(mode==="audit-browser") {const report=parse(resolve(option(args,"--report"))),input=resolve(option(args,"--input")),expected={runId:option(args,"--run-id"),nonce:option(args,"--nonce"),sourceCommit:option(args,"--source"),sourceTree:option(args,"--tree"),startedAt:option(args,"--started-at"),endedAt:option(args,"--ended-at")};const execution=browserExecution(report,expected);requireFact(realpathSync(input)===realpathSync(execution.attachment),"audit input differs from reported attachment");correlateBrowserCheckpoint(parse(input),{...expected,...execution});process.stdout.write(JSON.stringify({status:"passed-correlation-only",proofProduced:false})+"\n");}
    else if(mode==="audit-export") {const exportRoot=resolve(option(args,"--export")??resolve(root,".audit/par235/export"));process.stdout.write(JSON.stringify(auditExport(parse(resolve(exportRoot,"export-index.json")),exportRoot))+"\n");}
    else if (mode === "compile") {
      const exportRoot = resolve(option(args, "--export") ?? resolve(root, ".audit/par235/export"));
      const report = compileProof({ catalog: parse(catalogPath), index: parse(resolve(exportRoot, "export-index.json")), exportRoot, sourceCommit: git(["rev-parse", "HEAD"]),sourceTree:git(["rev-parse","HEAD^{tree}"]), codeHash: codeBinding() });
      const index=parse(resolve(exportRoot,"export-index.json"));index.files=index.files.filter((file)=>file.path!=="technical-matrix.json");writeSafe(exportRoot,"technical-matrix.json",report,index);writeFileSync(resolve(exportRoot,"export-index.json"),JSON.stringify(index,null,2)+"\n");auditExport(index,exportRoot);process.stdout.write(JSON.stringify({ technicalStatus: report.technicalStatus, ...report.counts, ownerAcceptance: report.ownerAcceptance, externalEvidence:"external_pending" }) + "\n");
    } else fail("usage: ft17_acceptance_check.mjs run|compile");
  } catch (error) { process.stderr.write(`${error instanceof Error ? error.message : "FT17 proof refused"}\n`); process.exitCode = 1; }
}

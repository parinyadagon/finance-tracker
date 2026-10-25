import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { crc32, deflateSync } from "node:zlib";
import { compileProof, validateCatalog } from "./ft17_acceptance_check.mjs";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"../../.."),catalog=JSON.parse(readFileSync(resolve(root,"apps/backend/test/ft17-acceptance-catalog.json"),"utf8"));
const digest=(value)=>createHash("sha256").update(value).digest("hex");
function fixture(t) {
  const outputRoot=resolve(root,".audit/par235/compiler-controls");mkdirSync(outputRoot,{recursive:true});const exportRoot=mkdtempSync(resolve(outputRoot,"run-"));
  t.after(()=>{const target=realpathSync(exportRoot);assert.ok(target.startsWith(realpathSync(outputRoot)+sep));rmSync(target,{recursive:true,force:true});});
  const sourceCommit="1".repeat(40),sourceTree="5".repeat(40),codeHash="2".repeat(64),index={schemaVersion:1,sourceCommit,codeInputHash:codeHash,files:[],runs:[]};
  const save=(path,value)=>{const text=Buffer.isBuffer(value)?value:JSON.stringify(value);mkdirSync(dirname(resolve(exportRoot,path)),{recursive:true});writeFileSync(resolve(exportRoot,path),text);const entry=index.files.find((file)=>file.path===path);if(entry)entry.sha256=digest(text);else index.files.push({path,sha256:digest(text)});};
  for(const runner of new Set(catalog.checks.map((check)=>check.runner))) {
    const id=randomUUID(),definitions=catalog.checks.filter((check)=>check.runner===runner),command=definitions[0].command,receipts=`${id}/receipts.json`,envelope=`${id}/envelope.json`;
    save(receipts,{schemaVersion:1,runId:id,checks:definitions.map((check)=>({id:check.id,proofKind:check.proofKind,source:check.source,test:check.test,sourceCommit,runId:id,command,status:"passed",executed:true}))});
    const correlation=runner==='browser'?{execution:`${id}/execution.json`,checkpoints:`${id}/checkpoints.json`}:{};
    if(runner==='browser'){const driverRunId=randomUUID(),nonceHash='a'.repeat(64);save(correlation.execution,{runId:id,sourceCommit,sourceTree,driverRunId,nonceHash,expected:1,skipped:0,unexpected:0,flaky:0,executed:true});save(correlation.checkpoints,{runId:driverRunId,runnerRunId:id,sourceCommit,sourceTree,nonceHash});}
    save(envelope,{schemaVersion:1,id,runner,sourceCommit,sourceTree,sourceTreeClean:true,codeInputHashStart:codeHash,codeInputHashEnd:codeHash,command,startedAt:"2026-10-25T00:00:00Z",endedAt:"2026-10-25T00:00:01Z",exitCode:0,status:"passed",receipts,...correlation});index.runs.push({id,envelope});
  }
  const input={catalog:structuredClone(catalog),index,exportRoot,sourceCommit,sourceTree,codeHash};
  const mutate=(runner,fn)=>{const run=index.runs.find((run)=>JSON.parse(readFileSync(resolve(exportRoot,run.envelope))).runner===runner);const envelope=JSON.parse(readFileSync(resolve(exportRoot,run.envelope)));const receipt=JSON.parse(readFileSync(resolve(exportRoot,envelope.receipts)));fn(envelope,receipt);save(envelope.receipts,receipt);save(run.envelope,envelope);};
  return {input,save,mutate};
}

test("canonical 54-case compiler keeps human and external acceptance pending",(t)=>{const {input}=fixture(t);const result=compileProof(input);assert.equal(result.counts.passed,54);assert.equal(result.acceptance.find((row)=>row.id==="AC6").status,"manual_pending");assert.equal(result.acceptance.find((row)=>row.id==="AC5").status,"external_pending");assert.equal(result.mergeAuthorized,false);});
test("compiler refuses missing clauses, broad package PASS, duplicate and unknown check IDs",(t)=>{
  for(const corrupt of [(e,r)=>{r.checks=[];},(e,r)=>{r.checks=[{...r.checks[0],id:"Go package PASS"}];},(e,r)=>{r.checks.push({...r.checks[0]});},(e,r)=>{r.checks[0].id="unknown";}]) {const f=fixture(t);f.mutate("go",corrupt);assert.throws(()=>compileProof(f.input));}
  const altered=structuredClone(catalog);altered.cases[0].clauses[0].checks=["check.full"];assert.throws(()=>validateCatalog(altered),/broad package PASS/);
});
test("compiler refuses stale source harness hashes, wrong proof source class command and unexpected skip",(t)=>{
  const corruptions=[(e,r)=>{e.sourceCommit="3".repeat(40);},(e,r)=>{e.sourceTree="6".repeat(40);},(e,r)=>{e.codeInputHashEnd="4".repeat(64);},(e,r)=>{e.sourceTreeClean=false;},(e,r)=>{e.exitCode=1;},(e,r)=>{e.command="echo PASS";for(const check of r.checks)check.command=e.command;},(e,r)=>{r.checks[0].source="apps/other.ts";},(e,r)=>{r.checks[0].proofKind="https-browser";},(e,r)=>{r.checks[0].status="skipped";},(e,r)=>{r.checks[0].executed=false;}];
  for(const corruption of corruptions){const f=fixture(t);f.mutate("go",corruption);assert.throws(()=>compileProof(f.input));}
});
test("compiler refuses missing changed unsafe artifacts and secret or fabricated human receipts",(t)=>{
  const changed=fixture(t);writeFileSync(resolve(changed.input.exportRoot,changed.input.index.files[0].path),"{}");assert.throws(()=>compileProof(changed.input),/hash mismatch/);
  const missing=fixture(t);missing.input.index.files[0].path="missing.json";assert.throws(()=>compileProof(missing.input),/missing/);
  for(const path of ["../outside.json","C:/private.json","/absolute.json","runs\\escape.json"]){const f=fixture(t);f.input.index.files[0].path=path;assert.throws(()=>compileProof(f.input),/unsafe artifact path/);}
  for(const sentinel of ["PRIVATE_SENTINEL","SECRET_SENTINEL","Bearer secret","finance_session=private","undoToken","idempotency-key","password"]){const f=fixture(t);f.mutate("browser",(e,r)=>{r.facts=sentinel;});assert.throws(()=>compileProof(f.input),/private material/);}
  const human=fixture(t);human.mutate("browser",(e,r)=>{r.checks.push({...r.checks[0],id:"AC6",status:"passed"});});assert.throws(()=>compileProof(human.input));
  for(const property of ["rawToken","debug","payload","key"]){const f=fixture(t);f.mutate("browser",(e,r)=>{r[property]="opaque non-sentinel material";});assert.throws(()=>compileProof(f.input));}
  const cli=(f,...args)=>spawnSync(process.execPath,[resolve(root,'apps/backend/test/ft17_acceptance_check.mjs'),...args],{encoding:'utf8'});
  for(const extension of ['log','png']){const f=fixture(t);f.save(`unsafe.${extension}`,Buffer.from('SECRET_SENTINEL Bearer private'));f.save('export-index.json',f.input.index);const result=cli(f,'audit-export','--export',f.input.exportRoot);assert.equal(result.status,1);assert.match(result.stderr,extension==='log'?/non-allowlisted artifact extension/:/invalid PNG signature/);}
  const chunk=(type,data)=>{const header=Buffer.alloc(8),tail=Buffer.alloc(4);header.writeUInt32BE(data.length);header.write(type,4);tail.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type),data])));return Buffer.concat([header,data,tail]);};
  const header=Buffer.alloc(13);header.writeUInt32BE(320,0);header.writeUInt32BE(100,4);header[8]=8;header[9]=2;const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.alloc(96100))),chunk('IEND',Buffer.alloc(0))]);
  const image=fixture(t);image.save('valid.png',png);image.save('export-index.json',image.input.index);image.input.index.files=image.input.index.files.filter((file)=>file.path!=='export-index.json');writeFileSync(resolve(image.input.exportRoot,'export-index.json'),JSON.stringify(image.input.index));assert.equal(cli(image,'audit-export','--export',image.input.exportRoot).status,0);
  const trailing=fixture(t);trailing.save('invalid.png',Buffer.concat([png,Buffer.from('SECRET_SENTINEL')]));writeFileSync(resolve(trailing.input.exportRoot,'export-index.json'),JSON.stringify(trailing.input.index));assert.equal(cli(trailing,'audit-export','--export',trailing.input.exportRoot).status,1);
  for(const fault of ['valid','skip','stale','nonce']){const f=fixture(t),input=resolve(f.input.exportRoot,'private-checkpoint.json'),reportPath=resolve(f.input.exportRoot,'private-machine.json'),runId=randomUUID(),nonce='b'.repeat(64),startedAt='2026-10-25T00:00:00Z',endedAt='2026-10-25T00:00:01Z';const receipt={runnerRunId:runId,runnerNonce:fault==='nonce'?'c'.repeat(64):nonce,runId:randomUUID(),sourceCommit:f.input.sourceCommit,sourceTree:f.input.sourceTree,runtimeSourceCommit:f.input.sourceCommit,startedAt:fault==='stale'?'2026-10-24T00:00:00Z':'2026-10-25T00:00:00.200Z',primaryErrorHash:null,cleanupErrorHash:null,ownerAcceptance:'manual_pending'};const report={stats:{expected:fault==='skip'?0:1,skipped:fault==='skip'?1:0,unexpected:0,flaky:0},errors:[],suites:[{specs:[{file:'reconciliation-full-stack.spec.ts',title:'FT17C owned HTTPS API PostgreSQL and browser proof',ok:true,tests:[{expectedStatus:'passed',status:'expected',results:[{status:'passed',retry:0,errors:[],startTime:'2026-10-25T00:00:00.100Z',duration:500,attachments:[{name:'ft17c-safe-checkpoints',contentType:'application/json',path:input}]}]}]}]}]};writeFileSync(input,JSON.stringify(receipt));writeFileSync(reportPath,JSON.stringify(report));const result=cli(f,'audit-browser','--report',reportPath,'--input',input,'--run-id',runId,'--nonce',nonce,'--source',f.input.sourceCommit,'--tree',f.input.sourceTree,'--started-at',startedAt,'--ended-at',endedAt);assert.equal(result.status,fault==='valid'?0:1);if(fault==='valid')assert.equal(JSON.parse(result.stdout).proofProduced,false);else assert.match(result.stderr,fault==='skip'?/zero skips/:fault==='stale'?/stale/:/nonce/);}
});

import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Page, type Route, type TestInfo } from "@playwright/test";
import { z } from "zod";
import { isAccountList, isAccountSummary } from "@/lib/api/account";
import { isTransactionDetail } from "@/lib/api/transaction";
import { isReconciliationResult } from "@/features/transactions/reconciliation/api";
import { isIncomeCategoryList, isExpenseCategoryList, isTransactionPage } from "@/features/transactions/api/contract";
import { resolveAPIRequestTarget } from "./request-target";
import { chooseDate, chooseTime } from "./controls";
import { adjustmentFor, assertAccounts, assertCleanupScope, assertRows, assertWorkerPurgeScope, balanceAt, instant, isoInstant, planReconciliation, type AccountExpectation, type ExpectedEntry, type ExpectedReceipt, type FixtureManifest, type PurgeRegistration } from "./reconciliation-full-stack-oracle";

const root = resolve(process.cwd(), "../..");
const origin = "https://preview.finance-tracker.localhost";
const rowSchema = z.object({ id: z.uuid(), owner: z.uuid(), kind: z.string(), amount: z.string(), at: z.string(), source: z.uuid().nullable(), destination: z.uuid().nullable(), category: z.uuid().nullable(), reason: z.string().nullable(), version: z.number().int(), deleted: z.boolean(), undoExpiresAt: z.string().nullable() });
const accountSchema = z.object({ id: z.uuid(), owner: z.uuid(), opening: z.string(), trackingStart: z.string(), version: z.number().int(), firstUsed: z.boolean() });
const claimSchema = z.object({ owner: z.uuid(), operation: z.string(), key: z.string(), resource: z.uuid().nullable(), finalized: z.boolean() });
const ownerSchema = z.object({ id: z.uuid(), username: z.string(), email: z.string() });
const cleanupSchema = z.object({ owner: ownerSchema.nullable(), accounts: z.array(z.uuid()), categories: z.array(z.uuid()), entries: z.array(z.uuid()), claims: z.array(claimSchema) });
const resourceOwnerSchema = z.object({ id: z.uuid(), owner: z.uuid() });
const fixtureObservationSchema = cleanupSchema.extend({ rows: z.array(rowSchema), observedAt: z.string(), accountOwners: z.array(resourceOwnerSchema), categoryOwners: z.array(resourceOwnerSchema) });
const targetSchema = z.object({ runtimeRoot: z.string(), origin: z.literal(origin), project: z.literal("finance-tracker-backend"), configFile:z.string(), database: z.literal("finance_preview"), schema: z.literal("public"), migration: z.number().int(), sourceCommit: z.string().regex(/^[0-9a-f]{40}$/), productionInputHash: z.string().regex(/^[0-9a-f]{64}$/), services: z.array(z.object({ service: z.string(), container: z.string(), image: z.string() })) }).strict();
type Target = z.infer<typeof targetSchema>;
type ProofKind = "https-api-db" | "https-browser" | "controlled-delivery-loss" | "controlled-ui-response" | "fixture-isolation";
type Check = { id: string; proofKind: ProofKind; status: "passed"; source: string; facts: Record<string, string | number | boolean>; limitations: string[] };
type Identity = { username: string; email: string; password: string; id: string | null; manifest: FixtureManifest | null };
type AccountRecovery = {kind:"account";name:string;opening:string;tracking:string;onboarding:boolean};
type ReconciliationRecovery = {kind:"reconciliation";receipt:ExpectedReceipt;reason:string;accountId:string};
type EntryRecovery = {kind:"entry";entry:ExpectedEntry};
type NoRecovery = {kind:"none"};
type Recovery = AccountRecovery | ReconciliationRecovery | EntryRecovery | NoRecovery;
type Intent = { owner: string; method: string; path: string; operation: string | null; key: string | null; body: unknown; outcome: "planned" | "bound" | "rejected"; resource: string | null; recovery:Recovery };
type Wire = { status: number; payload: unknown };
type Options = { page: Page; info: TestInfo };
type PlannedReconciliation = { intent: Intent; receipt: ExpectedReceipt; reason: string; account: AccountExpectation; original: unknown };
type FinancialRow = { key: string; hash: string; eligible: boolean };
type Deletion = { entry: ExpectedEntry; undoToken: string; expiresAt: bigint };
type UIAttempt = { key: string; body: string; result: unknown; status: number };
type UIFlow = { attempts: UIAttempt[]; committed: Promise<void>; finish: () => Promise<void>; close: () => Promise<void>; planned: () => PlannedReconciliation };
const financialSchema = z.array(z.object({ key: z.string(), row: z.string(), eligible: z.boolean() }));

function ensure(value: unknown, id: string): asserts value { if (!value) throw new Error(`FT17C assertion ${id}`); }
function assertUIInstant(expected:bigint,received:string) {ensure(instant(received)===expected,"declared-ui-instant");}
function hash(value: string | Uint8Array) { return createHash("sha256").update(value).digest("hex"); }
function literal(value: string) { ensure(!value.includes("\0"), "sql-literal"); return `'${value.replaceAll("'", "''")}'`; }
function runDocker(args: string[], input?: string) {
  const result = spawnSync("docker", args, { cwd: root, input, encoding: "utf8", timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
  ensure(!result.error && result.status === 0, "docker-operation");
  return result.stdout.trim();
}
function git(args: string[]) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  ensure(result.status === 0, "git-operation"); return result.stdout.trim();
}

class ReconciliationFixture {
  readonly runId = randomUUID();
  readonly startedAt = new Date().toISOString();
  readonly output = resolve(root, ".audit/par235/runs", this.runId);
  readonly identities: Identity[] = [];
  readonly intents: Intent[] = [];
  readonly accounts: AccountExpectation[] = [];
  readonly entries: ExpectedEntry[] = [];
  readonly deletions = new Map<string, PurgeRegistration>();
  readonly archived = new Set<string>();
  readonly checks: Check[] = [];
  readonly marker = `FT17C ${this.runId.slice(0, 8)}`;
  readonly baseline: FinancialRow[];
  readonly sourceCommit = git(["rev-parse", "HEAD"]);
  readonly sourceTree = git(["rev-parse", "HEAD^{tree}"]);
  private readonly markers = new Map<string, string>();
  private readonly target: Target;
  private readonly sqlContainer: string;

  constructor(target: Target) {
    this.target = target;
    const revision=spawnSync("git",["rev-parse","HEAD"],{cwd:target.runtimeRoot,encoding:"utf8"});ensure(revision.status===0&&revision.stdout.trim()===target.sourceCommit,"runtime-source-revision-binding");
    const binding=spawnSync("node",[resolve(root,"apps/backend/test/ft17_source_binding.mjs"),"--production",target.runtimeRoot],{cwd:root,encoding:"utf8"});
    ensure(binding.status===0&&binding.stdout===target.productionInputHash,"runtime-production-source-binding");
    const containers = target.services;
    ensure(containers.length === 4 && new Set(containers.map((item) => item.service)).size === 4, "runtime-services");
    for (const service of ["postgres-preview", "api-preview", "web-preview", "caddy"]) {
      const expected = containers.find((item) => item.service === service); ensure(expected, "runtime-service-present");
      const actual = runDocker(["ps", "--filter", `label=com.docker.compose.project=${target.project}`, "--filter", `label=com.docker.compose.service=${service}`, "--format", "{{.ID}}"]);
      ensure(actual === expected.container, "runtime-container-binding");
      const labels = z.record(z.string(), z.string()).parse(JSON.parse(runDocker(["inspect", "--format", "{{json .Config.Labels}}", actual])));
      const runtimeInfra = resolve(target.runtimeRoot, "infra").replaceAll("\\", "/").toLowerCase();
      ensure(resolve(labels["com.docker.compose.project.working_dir"]).replaceAll("\\", "/").toLowerCase() === runtimeInfra, "runtime-root-binding");
      ensure(resolve(target.configFile)===resolve(target.runtimeRoot,"infra/compose.yaml")&&resolve(labels["com.docker.compose.project.config_files"]).replaceAll("\\","/").toLowerCase()===resolve(target.configFile).replaceAll("\\","/").toLowerCase(),"runtime-compose-config-binding");
      ensure(labels["com.docker.compose.project"] === target.project && labels["com.docker.compose.service"] === service, "runtime-label-binding");
      ensure(runDocker(["inspect", "--format", "{{.Image}}", actual]) === expected.image, "runtime-image-binding");
    }
    const database = containers.find((item) => item.service === "postgres-preview"); ensure(database, "database-target");
    this.sqlContainer = database.container;
    ensure(this.sql("SELECT current_database()||':'||current_schema();") === `${target.database}:${target.schema}`, "runtime-database-binding");
    ensure(this.sql("SELECT max(version_id) FROM goose_db_version WHERE is_applied;") === String(target.migration), "runtime-migration-binding");
    this.baseline = this.financialSnapshot();
  }

  sql(statement: string) {
    return runDocker(["exec", "-i", this.sqlContainer, "psql", "-X", "-qAt", "-U", "postgres", "-d", this.target.database, "-v", "ON_ERROR_STOP=1"], `SET standard_conforming_strings=on;\n${statement}`);
  }
  json(statement: string): unknown { return JSON.parse(this.sql(statement)); }
  async journal() {
    await mkdir(this.output, { recursive: true });
    const path = resolve(this.output, "private-manifest.json");
    await writeFile(`${path}.tmp`, JSON.stringify({ runId: this.runId, target: this.target, identities: this.identities, intents: this.intents, accounts:this.accounts, entries:this.entries, deletions:[...this.deletions.values()], baseline:this.baseline }, (_key,value)=>typeof value==="bigint"?value.toString():value, 2), { mode: 0o600 });
    await rename(`${path}.tmp`, path);
  }
  checkpoint(id: string, proofKind: ProofKind, facts: Record<string, string | number | boolean> = {}, limitations: string[] = []) {
    ensure(!this.checks.some((check) => check.id === id), "duplicate-checkpoint");
    this.checks.push({ id, proofKind, status: "passed", source: "apps/frontend/test/e2e/reconciliation-full-stack-fixture.ts", facts, limitations });
  }
  async newIdentity(): Promise<Identity> {
    const username = `par235_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const identity: Identity = { username, email: `${username}@example.com`, password: randomUUID(), id: null, manifest: null };
    this.identities.push(identity); await this.journal(); return identity;
  }
  async bindOwner(identity: Identity) {
    ensure(/^par235_[a-z0-9]{16}$/.test(identity.username), "owner-namespace");
    const owner = ownerSchema.parse(this.json(`SELECT jsonb_build_object('id',id,'username',username,'email',email) FROM users WHERE username=${literal(identity.username)} AND email=${literal(identity.email)};`));
    ensure(identity.id === null || identity.id === owner.id, "owner-bind-once");
    identity.id = owner.id;
    identity.manifest = { owner, accounts: [], categories: [], entries: [], claims: [] };
    ensure(this.sql(`SELECT count(*) FROM accounts WHERE user_id=${literal(owner.id)};`) === "0", "new-owner-no-accounts");
    ensure(this.sql(`SELECT count(*) FROM transactions WHERE user_id=${literal(owner.id)};`) === "0", "new-owner-no-transactions");
    await this.journal();
  }
  async auth(page: Page, identity: Identity, register: boolean) {
    const templatePath=resolve(root,".audit/par235/private-owner-template.json");
    if(register) {
      let template:unknown=null;try{template=JSON.parse(await readFile(templatePath,"utf8"));}catch(error){ensure(error instanceof Error&&"code" in error&&error.code==="ENOENT","private-template-read");}
      if(template) {
        const saved=z.object({namespace:z.literal("par235"),password:z.string(),passwordHash:z.string().startsWith("$argon2id$")}).strict().parse(template);
        identity.password=saved.password;await this.journal();
        this.sql(`INSERT INTO users(username,email,email_normalized,password_hash) VALUES(${literal(identity.username)},${literal(identity.email)},${literal(identity.email)},${literal(saved.passwordHash)});`);
        await this.bindOwner(identity);await this.auth(page,identity,false);return;
      }
    }
    await page.goto(register ? "/sign-up" : "/login");
    const submit = page.getByRole("button", { name: register ? "สร้างบัญชี" : "เข้าสู่ระบบ", exact: true });
    const name = page.getByLabel(register ? "ชื่อผู้ใช้" : "อีเมลหรือชื่อผู้ใช้", { exact: true });
    await expect.poll(async () => { await submit.click(); return name.getAttribute("aria-invalid"); }).toBe("true");
    await name.fill(identity.username);
    if (register) await page.getByLabel("อีเมล", { exact: true }).fill(identity.email);
    await page.getByLabel("รหัสผ่าน", { exact: true }).fill(identity.password);
    if (register) await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill(identity.password);
    const response = page.waitForResponse((value) => value.url().endsWith(register ? "/api/auth/sign-up" : "/api/auth/login") && value.request().method() === "POST");
    await submit.click(); ensure((await response).status() === (register ? 201 : 200), "auth-status");
    if (register) { await expect(page).toHaveURL(/\/onboarding$/); await this.bindOwner(identity);const passwordHash=this.sql(`SELECT password_hash FROM users WHERE id=${literal(this.owner(identity).id)} AND username=${literal(identity.username)} AND email=${literal(identity.email)};`);await writeFile(templatePath,JSON.stringify({namespace:"par235",password:identity.password,passwordHash}),{mode:0o600}); }
    else if(this.owner(identity).manifest.accounts.length===0) {await expect(page).toHaveURL(/\/onboarding$/);await expect(page.getByRole("button",{name:"สร้างบัญชีแรก",exact:true})).toBeVisible();}
    else {await expect(page.getByRole("heading",{name:/ภาพรวมเดือน/})).toBeVisible();}
  }
  async read(page: Page, path: string): Promise<unknown> {
    const response = await page.evaluate(async (path) => { const result = await fetch(path, { cache: "no-store" }); return { status: result.status, payload: await result.json() as unknown }; }, path);
    ensure(response.status === 200, "admitted-read"); return response.payload;
  }
  async plan(identity: Identity, method: string, path: string, body: unknown, operation: string | null = null, key: string | null = null,recovery:Recovery={kind:"none"}) {
    ensure(identity.id && identity.manifest, "planned-owner-bound");
    const intent: Intent = { owner: identity.id, method, path, body, operation, key, outcome: "planned", resource: null,recovery };
    this.intents.push(intent); await this.journal(); return intent;
  }
  async send(page: Page, intent: Intent, csrf = true): Promise<Wire> {
    return page.evaluate(async ({ intent, csrf }) => {
      const bootstrap = await fetch("/api/auth/csrf", { cache: "no-store" });
      const value: unknown = await bootstrap.json();
      if (!value || typeof value !== "object" || !("token" in value) || typeof value.token !== "string") throw new Error("FT17C CSRF bootstrap");
      const result = await fetch(intent.path, { method: intent.method, headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": value.token } : {}), ...(intent.key ? { "Idempotency-Key": intent.key } : {}) }, body: JSON.stringify(intent.body) });
      return { status: result.status, payload: await result.json() as unknown };
    }, { intent, csrf });
  }
  owner(identity: Identity) { ensure(identity.id && identity.manifest, "bound-owner"); return { id: identity.id, manifest: identity.manifest }; }
  async account(page: Page, identity: Identity, alias: string, opening: bigint, tracking: string, onboarding = false) {
    const body = { name: `${this.marker} ${alias}`, type: "cash", openingBalanceMinor: opening.toString(), trackingStartDate: tracking };
    const intent = await this.plan(identity, "POST", onboarding ? "/api/onboarding/complete" : "/api/accounts", body,null,null,{kind:"account",name:body.name,opening:body.openingBalanceMinor,tracking,onboarding});
    const wire = await this.send(page, intent); ensure(wire.status === 201 && isAccountSummary(wire.payload), "create-account");
    const result = wire.payload; ensure(result.name === body.name && result.openingBalanceMinor === body.openingBalanceMinor && result.version === 1, "bind-planned-account");
    const owner = this.owner(identity);
    if(onboarding) ensure(owner.manifest.categories.length===0,"bootstrap-categories-once");
    const categories=onboarding?z.array(z.uuid()).parse(this.json(`SELECT COALESCE(jsonb_agg(id ORDER BY id),'[]') FROM categories WHERE user_id=${literal(owner.id)};`)):owner.manifest.categories;
    const account: AccountExpectation = { id: result.id, owner: owner.id, opening, trackingStart: instant(`${tracking}T00:00:00+07:00`), version: 1, firstUsed: "never" };
    owner.manifest.accounts.push(result.id);owner.manifest.categories=categories;this.accounts.push(account);intent.resource=result.id;intent.outcome="bound";await this.journal(); return account;
  }
  async reconcilePlan(identity: Identity, account: AccountExpectation, actual: bigint, at: bigint, reason: string, key: string = randomUUID()) {
    const receipt = planReconciliation(account, this.entries, actual, at);
    const intent = await this.plan(identity,"POST",`/api/accounts/${account.id}/reconciliations`,{ actualBalanceMinor: actual.toString(), occurredAt: isoInstant(at), reason },"reconcile_account",key,{kind:"reconciliation",receipt,reason,accountId:account.id});
    return { intent, receipt, reason, account, original: null } satisfies PlannedReconciliation;
  }
  async bindReconciliation(identity: Identity, planned: PlannedReconciliation, wire: Wire) {
    ensure(isReconciliationResult(wire.payload),"reconciliation-contract");
    const result=wire.payload, expected=planned.receipt;
    ensure(planned.intent.key && planned.intent.operation,"planned-claim");
    ensure(wire.status===(expected.difference===BigInt("0")?200:201) && result.accountId===expected.accountId && instant(result.occurredAt)===expected.occurredAt && result.calculatedBalanceMinor===expected.calculated.toString() && result.actualBalanceMinor===expected.actual.toString() && result.differenceMinor===expected.difference.toString(),"independent-reconciliation-receipt");
    const owner=this.owner(identity);
    if (result.status==="created") {
      ensure(expected.difference!==BigInt("0") && result.adjustment.version===1,"planned-created-variant");
      this.entries.push(adjustmentFor(expected,owner.id,result.adjustment.id,planned.reason));
      owner.manifest.entries.push(result.adjustment.id); planned.intent.resource=result.adjustment.id; planned.account.firstUsed="used";
      planned.receipt={...expected,adjustment:{id:result.adjustment.id,version:1}};
    } else ensure(expected.difference===BigInt("0") && result.adjustment===null,"planned-noop-variant");
    owner.manifest.claims.push({owner:owner.id,operation:planned.intent.operation,key:planned.intent.key,resource:planned.intent.resource,finalized:true});
    planned.intent.outcome="bound"; planned.original=structuredClone(result); await this.journal(); this.assertLedger(identity); return result;
  }
  async reconcile(page: Page, identity: Identity, account: AccountExpectation, actual: bigint, at: bigint, reason: string) {
    const planned=await this.reconcilePlan(identity,account,actual,at,reason);
    await this.bindReconciliation(identity,planned,await this.send(page,planned.intent)); return planned;
  }
  async replay(page: Page, planned: PlannedReconciliation) {
    const wire=await this.send(page,planned.intent); ensure(JSON.stringify(wire.payload)===JSON.stringify(planned.original),"immutable-original-replay"); return wire;
  }
  async editReason(page: Page, identity: Identity, entry: ExpectedEntry, reason: string, version = entry.version) {
    const intent=await this.plan(identity,"PATCH",`/api/transactions/${entry.id}/adjustment-reason`,{reason,version});
    const wire=await this.send(page,intent);
    if(wire.status===200) { ensure(isTransactionDetail(wire.payload) && wire.payload.version===version+1 && wire.payload.note===reason,"reason-version"); entry.reason=reason; entry.version++; intent.outcome="bound"; }
    else intent.outcome="rejected";
    await this.journal(); this.assertLedger(identity); return wire;
  }
  async delete(page:Page,identity:Identity,entry:ExpectedEntry):Promise<Deletion> {
    const intent=await this.plan(identity,"DELETE",`/api/transactions/${entry.id}`,{version:entry.version});
    const wire=await this.send(page,intent); ensure(wire.status===200,"delete-status");
    const result=this.bindDeletion(identity,entry,wire.payload);intent.outcome="bound"; await this.journal(); this.assertLedger(identity); return result;
  }
  bindDeletion(identity:Identity,entry:ExpectedEntry,payload:unknown):Deletion {
    const result=z.object({undoToken:z.string().min(1),undoExpiresAt:z.string(),serverTime:z.string()}).parse(payload);
    const expiresAt=instant(result.undoExpiresAt),serverTime=instant(result.serverTime);
    ensure(entry.owner===this.owner(identity).id&&entry.lifecycle==="active"&&!this.deletions.has(entry.id),"delete-registered-active-owner");
    ensure(expiresAt-serverTime<=BigInt("10000000")&&expiresAt>serverTime,"undo-live-window");
    entry.lifecycle="deleted";entry.version++;
    this.deletions.set(entry.id,{id:entry.id,owner:entry.owner,version:entry.version,expiresAt});
    return {entry,undoToken:result.undoToken,expiresAt};
  }
  async undo(page:Page,identity:Identity,deletion:Deletion,expectedStatus=200) {
    const intent=await this.plan(identity,"POST","/api/transactions/undo",{undoToken:deletion.undoToken});
    const wire=await this.send(page,intent); ensure(wire.status===expectedStatus,"undo-status");
    if(expectedStatus===200) { deletion.entry.lifecycle="active"; deletion.entry.version++;this.deletions.delete(deletion.entry.id); intent.outcome="bound"; } else intent.outcome="rejected";
    await this.journal(); this.assertLedger(identity);
  }
  async uiReconciliation(page:Page,identity:Identity,account:AccountExpectation,actual:bigint,reason:string,expectedAt:bigint,loss=false):Promise<UIFlow> {
    let release=()=>{},committed=()=>{},finished=()=>{};
    const releasePromise=new Promise<void>((yes)=>{release=yes;}), committedPromise=new Promise<void>((yes)=>{committed=yes;}), finishedPromise=new Promise<void>((yes)=>{finished=yes;});
    const attempts:UIAttempt[]=[];
    const path=`/api/accounts/${account.id}/reconciliations`,pattern=`**${path}`,target=resolveAPIRequestTarget(origin);
    const receipt=planReconciliation(account,this.entries,actual,expectedAt),intent=await this.plan(identity,"POST",path,{actualBalanceMinor:actual.toString(),occurredAt:isoInstant(expectedAt),reason},"reconcile_account",null,{kind:"reconciliation",receipt,reason,accountId:account.id});
    const planned:PlannedReconciliation={intent,receipt,reason,account,original:null};
    const handler=async(route:Route)=>{
      if(route.request().method()!=="POST") { await route.continue(); return; }
      const headers=await route.request().allHeaders(),body=route.request().postData(); ensure(body,"ui-body");
      const command=z.object({actualBalanceMinor:z.string(),occurredAt:z.string(),reason:z.string()}).strict().parse(JSON.parse(body));
      const key=headers["idempotency-key"]; ensure(key && command.actualBalanceMinor===actual.toString() && command.reason===reason,"declared-ui-input");assertUIInstant(expectedAt,command.occurredAt);
      if(!attempts.length) {planned.intent.key=key;await this.journal();}
      else ensure(planned.intent.key===key && attempts[0]?.body===body,"same-frozen-key-body");
      const response=await route.fetch({url:`${target.baseURL}${path}`,headers:{...headers,Host:target.host}});
      const wire={status:response.status(),payload:await response.json() as unknown};
      attempts.push({key,body,result:wire.payload,status:wire.status});
      if(attempts.length===1) { await this.bindReconciliation(identity,planned,wire); committed(); if(loss) { await releasePromise; try { await route.abort("failed"); } catch { ensure(new URL(page.url()).pathname==="/login","late-abort"); } finished(); return; } }
      else ensure(JSON.stringify(wire.payload)===JSON.stringify(planned.original),"ui-replay-original");
      await route.fulfill({response}); finished();
    };
    await page.route(pattern,handler);
    return {attempts,committed:committedPromise,finish:async()=>{release();await finishedPromise;},close:async()=>{release();await page.unroute(pattern,handler);},planned:()=>planned};
  }
  async ordinary(page: Page, identity: Identity, entry: ExpectedEntry) {
    const kind=entry.kind; ensure(kind!=="adjustment","ordinary-input-kind");
    const body={ amountMinor:entry.amount.toString(), occurredAt:isoInstant(entry.at), note:entry.reason, ...(entry.source?{sourceAccountId:entry.source}:{}), ...(entry.destination?{destinationAccountId:entry.destination}:{}), ...(entry.category?{categoryId:entry.category}:{}) };
    const intent=await this.plan(identity,"POST",`/api/transactions/${kind}`,body,`create_${kind}`,randomUUID(),{kind:"entry",entry});
    const wire=await this.send(page,intent); ensure(wire.status===201,"ordinary-create");
    const result=z.object({id:z.uuid(),version:z.literal(1)}).parse(wire.payload);
    const owner=this.owner(identity); const bound={...entry,id:result.id}; this.entries.push(bound); owner.manifest.entries.push(result.id);
    for(const account of this.accounts) if(account.id===entry.source || account.id===entry.destination) account.firstUsed="used";
    ensure(intent.key && intent.operation,"ordinary-claim"); owner.manifest.claims.push({owner:owner.id,operation:intent.operation,key:intent.key,resource:result.id,finalized:true}); intent.outcome="bound"; intent.resource=result.id; await this.journal(); this.assertLedger(identity); return bound;
  }
  rows(identity: Identity) {
    return z.array(rowSchema).parse(this.json(`SELECT ${this.rowObservationSQL(`user_id=${literal(this.owner(identity).id)}`)};`));
  }
  assertLedger(identity: Identity) {
    const owner=this.owner(identity);
    ensure(assertWorkerPurgeScope(owner.manifest,this.entries.filter((row)=>row.owner===owner.id),this.deletionRegistrations(identity),this.cleanupObservation(identity)).action==="delete","complete-owned-resource-claim-manifest");
    const accounts=z.array(accountSchema).parse(this.json(`SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'owner',user_id,'opening',opening_balance_minor::text,'trackingStart',tracking_start_date::text,'version',version,'firstUsed',first_used_at IS NOT NULL) ORDER BY id),'[]') FROM accounts WHERE user_id=${literal(owner.id)};`));
    assertAccounts(this.accounts.filter((row)=>row.owner===owner.id),accounts);
    for(const account of accounts) {
      const marker=this.sql(`SELECT COALESCE(first_used_at::text,'') FROM accounts WHERE id=${literal(account.id)};`);
      const previous=this.markers.get(account.id); if(previous) ensure(marker===previous,"monotonic-opaque-marker"); if(marker) this.markers.set(account.id,marker);
    }
  }
  async assertBalances(page:Page,identity:Identity) {
    this.assertLedger(identity);
    const values=await this.read(page,"/api/accounts"); ensure(isAccountList(values),"account-read-contract");
    for(const account of this.accounts.filter((row)=>row.owner===this.owner(identity).id)) {
      if(this.archived.has(account.id)) continue;
      const observed=values.find((row)=>row.id===account.id); ensure(observed && BigInt(observed.balanceMinor)===balanceAt(account,this.entries,instant(new Date().toISOString())),"independent-current-balance");
    }
  }
  cleanupObservation(identity:Identity) {
    return fixtureObservationSchema.parse(this.json(this.cleanupObservationSQL(identity,true)));
  }
  private deletionRegistrations(identity:Identity) {
    const owner=this.owner(identity).id;
    return [...this.deletions.values()].filter((registration)=>registration.owner===owner||this.entries.some((entry)=>entry.owner===owner&&entry.id===registration.id));
  }
  private cleanupObservationSQL(identity:Identity,includeClock:boolean) {
    const owner=this.owner(identity);
    const registered=(ids:string[])=>ids.length?` OR id IN (${ids.map(literal).join(",")})`:"";
    const entryIds=[...new Set([...owner.manifest.entries,...this.entries.filter((entry)=>entry.owner===owner.id).map((entry)=>entry.id)])];
    const tuples=owner.manifest.claims.map((claim)=>`(user_id=${literal(claim.owner)} AND operation=${literal(claim.operation)} AND idempotency_key=${literal(claim.key)})`).join(" OR ");
    return `SELECT jsonb_build_object('owner',(SELECT jsonb_build_object('id',id,'username',username,'email',email) FROM users WHERE id=${literal(owner.id)}),'accounts',(SELECT COALESCE(jsonb_agg(id ORDER BY id),'[]') FROM accounts WHERE user_id=${literal(owner.id)}${registered(owner.manifest.accounts)}),'categories',(SELECT COALESCE(jsonb_agg(id ORDER BY id),'[]') FROM categories WHERE user_id=${literal(owner.id)}${registered(owner.manifest.categories)}),'entries',(SELECT COALESCE(jsonb_agg(id ORDER BY id),'[]') FROM transactions WHERE user_id=${literal(owner.id)}${registered(entryIds)}),'claims',(SELECT COALESCE(jsonb_agg(jsonb_build_object('owner',user_id,'operation',operation,'key',idempotency_key,'resource',resource_id,'finalized',response_metadata<>'{}'::jsonb) ORDER BY operation,idempotency_key),'[]') FROM idempotency_records WHERE user_id=${literal(owner.id)}${tuples?` OR ${tuples}`:""}),'accountOwners',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'owner',user_id) ORDER BY id),'[]') FROM accounts WHERE user_id=${literal(owner.id)}${registered(owner.manifest.accounts)}),'categoryOwners',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'owner',user_id) ORDER BY id),'[]') FROM categories WHERE user_id=${literal(owner.id)}${registered(owner.manifest.categories)}),'rows',${this.rowObservationSQL(`user_id=${literal(owner.id)}${registered(entryIds)}`)}${includeClock?`, 'observedAt',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`:""})`;
  }
  private rowObservationSQL(scope:string) {
    return `(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'owner',user_id,'kind',type,'amount',amount_minor::text,'at',to_char(occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'source',source_account_id,'destination',destination_account_id,'category',category_id,'reason',note,'version',version,'deleted',deleted_at IS NOT NULL,'undoExpiresAt',CASE WHEN undo_expires_at IS NULL THEN NULL ELSE to_char(undo_expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END) ORDER BY id),'[]') FROM transactions WHERE ${scope})`;
  }
  async recoverPlannedCreates(identity:Identity) {
    const owner=this.owner(identity);
    for(const intent of this.intents.filter((intent)=>intent.owner===owner.id&&intent.outcome==="planned"&&intent.recovery.kind!=="none")) {
      const recovery=intent.recovery;
      if(recovery.kind==="account") {
        const rows=z.array(z.object({id:z.uuid(),opening:z.string(),tracking:z.string(),version:z.number(),used:z.boolean(),type:z.string()})).parse(this.json(`SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'opening',opening_balance_minor::text,'tracking',tracking_start_date::text,'version',version,'used',first_used_at IS NOT NULL,'type',type)),'[]') FROM accounts WHERE user_id=${literal(owner.id)} AND name=${literal(recovery.name)};`));
        ensure(rows.length<=1,"recovery-account-unique");if(rows.length===0)continue;const row=rows[0];ensure(row.opening===recovery.opening&&row.tracking===recovery.tracking&&row.version===1&&!row.used&&row.type==="cash","recovery-planned-account-shape");
        if(recovery.onboarding) ensure(owner.manifest.categories.length===0,"recovery-bootstrap-once");
        const categories=recovery.onboarding?z.array(z.uuid()).parse(this.json(`SELECT COALESCE(jsonb_agg(id ORDER BY id),'[]') FROM categories WHERE user_id=${literal(owner.id)};`)):owner.manifest.categories;
        owner.manifest.accounts.push(row.id);owner.manifest.categories=categories;this.accounts.push({id:row.id,owner:owner.id,opening:BigInt(recovery.opening),trackingStart:instant(`${recovery.tracking}T00:00:00+07:00`),version:1,firstUsed:"never"});
        intent.resource=row.id;intent.outcome="bound";await this.journal();continue;
      }
      if(recovery.kind==="none")continue;
      if(!intent.key) {ensure(recovery.kind==="reconciliation"&&intent.operation==="reconcile_account","unforwarded-ui-intent-only");intent.outcome="rejected";await this.journal();continue;}
      ensure(intent.operation,"recovery-exact-claim-tuple");
      const claims=z.array(z.object({resource:z.uuid().nullable(),metadata:z.string(),finalized:z.boolean(),requestHash:z.string()})).parse(this.json(`SELECT COALESCE(jsonb_agg(jsonb_build_object('resource',resource_id,'metadata',response_metadata::text,'finalized',response_metadata<>'{}'::jsonb,'requestHash',encode(request_hash,'hex'))),'[]') FROM idempotency_records WHERE user_id=${literal(owner.id)} AND operation=${literal(intent.operation)} AND idempotency_key=${literal(intent.key)};`));
      ensure(claims.length<=1,"recovery-claim-unique");if(!claims.length)continue;const claim=claims[0];ensure(claim.finalized,"recovery-claim-finalized");
      if(recovery.kind==="reconciliation") {
        const quoted=(value:string)=>JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,(character)=>`\\u${character.charCodeAt(0).toString(16).padStart(4,"0")}`);
        const time=isoInstant(recovery.receipt.occurredAt).replace(/\.0+Z$/,"Z").replace(/(\.\d*?[1-9])0+Z$/,"$1Z");
        const canonical=`{"AccountID":${quoted(recovery.receipt.accountId)},"ActualBalanceMinor":${recovery.receipt.actual.toString()},"OccurredAt":${quoted(time)},"Reason":${quoted(recovery.reason.trim().normalize("NFC"))}}`;
        ensure(hash(canonical)===claim.requestHash,"recovery-exact-canonical-request-hash");
        const metadata=z.object({kind:z.literal("account-reconciliation"),version:z.literal(1),snapshot:z.object({AccountID:z.string(),OccurredAt:z.string(),CalculatedBalanceMinor:z.string(),ActualBalanceMinor:z.string(),DifferenceMinor:z.string()}),adjustment:z.object({ID:z.uuid(),Version:z.literal(1)}).nullable()}).parse(this.json(`SELECT jsonb_build_object('kind',response_metadata->>'kind','version',(response_metadata->>'version')::integer,'snapshot',jsonb_build_object('AccountID',response_metadata->'snapshot'->>'AccountID','OccurredAt',response_metadata->'snapshot'->>'OccurredAt','CalculatedBalanceMinor',response_metadata->'snapshot'->>'CalculatedBalanceMinor','ActualBalanceMinor',response_metadata->'snapshot'->>'ActualBalanceMinor','DifferenceMinor',response_metadata->'snapshot'->>'DifferenceMinor'),'adjustment',response_metadata->'adjustment') FROM idempotency_records WHERE user_id=${literal(owner.id)} AND operation=${literal(intent.operation)} AND idempotency_key=${literal(intent.key)};`));
        const expected=recovery.receipt;ensure(metadata.snapshot.AccountID===expected.accountId&&instant(metadata.snapshot.OccurredAt)===expected.occurredAt&&metadata.snapshot.CalculatedBalanceMinor===expected.calculated.toString()&&metadata.snapshot.ActualBalanceMinor===expected.actual.toString()&&metadata.snapshot.DifferenceMinor===expected.difference.toString(),"recovery-independent-original-snapshot");
        if(expected.difference===BigInt("0"))ensure(claim.resource===null&&metadata.adjustment===null,"recovery-noop-sql-null");
        else {ensure(claim.resource&&metadata.adjustment?.ID===claim.resource,"recovery-adjustment-identity");const entry=adjustmentFor(expected,owner.id,claim.resource,recovery.reason);assertRows([entry],this.rows(identity).filter((row)=>row.id===claim.resource));const account=this.accounts.find((account)=>account.id===recovery.accountId);ensure(account,"recovery-account");this.entries.push(entry);owner.manifest.entries.push(claim.resource);account.firstUsed="used";}
      } else {
        ensure(claim.resource,"recovery-entry-resource");const entry={...recovery.entry,id:claim.resource};assertRows([entry],this.rows(identity).filter((row)=>row.id===claim.resource));this.entries.push(entry);owner.manifest.entries.push(claim.resource);for(const account of this.accounts)if(account.id===entry.source||account.id===entry.destination)account.firstUsed="used";
      }
      owner.manifest.claims.push({owner:owner.id,operation:intent.operation,key:intent.key,resource:claim.resource,finalized:true});intent.resource=claim.resource;intent.outcome="bound";await this.journal();
    }
  }
  ownerFingerprint(identity:Identity) {
    const owner=this.owner(identity).id;
    return hash(this.sql(`SELECT jsonb_build_object('accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM accounts a WHERE user_id=${literal(owner)}),'transactions',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM transactions t WHERE user_id=${literal(owner)}),'categories',(SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') FROM categories c WHERE user_id=${literal(owner)}),'claims',(SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY operation,idempotency_key),'[]') FROM idempotency_records i WHERE user_id=${literal(owner)}));`));
  }
  private financialSnapshot():FinancialRow[] {
    const excluded=this.identities.flatMap((identity)=>identity.id?[literal(identity.id)]:[]);
    const scope=excluded.length?` WHERE user_id NOT IN (${excluded.join(",")})`:"";
    const rows=financialSchema.parse(this.json(`SELECT COALESCE(jsonb_agg(x ORDER BY key),'[]') FROM (SELECT 'account:'||id::text AS key,to_jsonb(a)::text AS row,false AS eligible FROM accounts a${scope} UNION ALL SELECT 'category:'||id::text,to_jsonb(c)::text,false FROM categories c${scope} UNION ALL SELECT 'transaction:'||id::text,to_jsonb(t)::text,deleted_at IS NOT NULL AND undo_expires_at<clock_timestamp() FROM transactions t${scope} UNION ALL SELECT 'claim:'||user_id::text||':'||operation||':'||idempotency_key,to_jsonb(i)::text,expires_at<clock_timestamp() FROM idempotency_records i${scope}) x;`));
    return rows.map((row)=>({key:row.key,hash:hash(row.row),eligible:row.eligible}));
  }
  async cleanup() {
    for(const identity of [...this.identities].reverse()) {
      if(!identity.manifest) {
        const matches=this.sql(`SELECT count(*) FROM users WHERE username=${literal(identity.username)} OR email=${literal(identity.email)};`);
        if(matches==="1") await this.bindOwner(identity);
        else { ensure(matches==="0","unbound-owner-requires-recovery"); continue; }
      }
      await this.recoverPlannedCreates(identity);
      const owner=this.owner(identity), observation=this.cleanupObservation(identity);
      const registrations=this.deletionRegistrations(identity);
      const scope=assertWorkerPurgeScope(owner.manifest,this.entries.filter((row)=>row.owner===owner.id),registrations,observation);
      if(scope.action==="absent") continue;
      const guard=literal(JSON.stringify(observation)),registered=literal(JSON.stringify(registrations.map((row)=>({id:row.id,expiresAt:isoInstant(row.expiresAt)}))));
      this.sql(`BEGIN; LOCK TABLE users,accounts,categories,transactions,idempotency_records IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE actual jsonb; expected jsonb := ${guard}::jsonb-'observedAt'; candidate text; BEGIN
actual := (${this.cleanupObservationSQL(identity,false)});
FOR candidate IN SELECT id FROM jsonb_to_recordset(${registered}::jsonb) AS registration(id text,"expiresAt" text) WHERE "expiresAt"::timestamptz<clock_timestamp() LOOP
IF NOT (actual->'entries' ? candidate) THEN
expected := jsonb_set(expected,'{entries}',(SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]') FROM jsonb_array_elements(expected->'entries') WHERE value<>to_jsonb(candidate)));
expected := jsonb_set(expected,'{rows}',(SELECT COALESCE(jsonb_agg(value ORDER BY value->>'id'),'[]') FROM jsonb_array_elements(expected->'rows') WHERE value->>'id'<>candidate));
END IF; END LOOP;
IF actual<>expected THEN RAISE EXCEPTION 'fixture changed after guard'; END IF; END $$;
DELETE FROM idempotency_records WHERE user_id=${literal(owner.id)}; DELETE FROM transactions WHERE user_id=${literal(owner.id)}; DELETE FROM accounts WHERE user_id=${literal(owner.id)}; DELETE FROM categories WHERE user_id=${literal(owner.id)}; DELETE FROM sessions WHERE user_id=${literal(owner.id)}; DELETE FROM security_events WHERE user_id=${literal(owner.id)}; DELETE FROM users WHERE id=${literal(owner.id)} AND username=${literal(identity.username)} AND email=${literal(identity.email)}; COMMIT;`);
      ensure(assertCleanupScope(owner.manifest,this.cleanupObservation(identity))==="absent","cleanup-empty");
    }
  }
  assertNonfixture() {
    const current=this.financialSnapshot(), before=new Map(this.baseline.map((row)=>[row.key,row])); let purged=0;
    for(const row of current) { ensure(before.get(row.key)?.hash===row.hash,"nonfixture-row-unchanged"); before.delete(row.key); }
    for(const row of before.values()) { ensure(row.eligible,"nonfixture-only-baseline-expired-removal"); purged++; }
    this.checkpoint("fixture.nonfixture","fixture-isolation",{unchanged:true,baselineWorkerEligibleRemovals:purged});
  }
}

export async function runReconciliationFullStackProof({page,info}:Options) {
  const runnerNonce=process.env.FT17C_RUN_NONCE,runnerRunId=process.env.FT17C_RUN_ID;ensure(runnerNonce&&/^[0-9a-f]{64}$/.test(runnerNonce)&&runnerRunId&&/^[0-9a-f-]{36}$/.test(runnerRunId),"fresh-runner-correlation-required");
  const targetFile=process.env.FT17C_TARGET_FILE; ensure(targetFile,"explicit-runtime-target-file");
  const target=targetSchema.parse(JSON.parse(await readFile(resolve(targetFile),"utf8")));
  let refusedTargets=0;
  for(const wrong of [{...target,sourceCommit:"0".repeat(40)},{...target,productionInputHash:"0".repeat(64)},{...target,services:target.services.map((service,index)=>index===0?{...service,image:`sha256:${"0".repeat(64)}`}:service)},{...target,configFile:resolve(target.runtimeRoot,"wrong-compose.yaml")}]) {try{new ReconciliationFixture(wrong);}catch{refusedTargets++;}}
  ensure(refusedTargets===4,"wrong-runtime-source-hash-image-config-refused");
  const fixture=new ReconciliationFixture(target);
  let primary:string|null=null,cleanup:string|null=null;
  try {
    await fixture.journal();
    fixture.checkpoint("fixture.target-binding","fixture-isolation",{wrongSourceHashImageConfigRefused:4,explicitRuntimeTuple:true});
    await runOwnedJourneys(fixture,page);
  } catch(error) { primary=hash(error instanceof Error?error.message:"unknown failure");await writeFile(resolve(fixture.output,"private-failure.txt"),error instanceof Error?error.stack??error.message:"unknown failure",{mode:0o600}); }
  try { await fixture.cleanup(); await fixture.cleanup(); fixture.checkpoint("fixture.cleanup-twice","fixture-isolation",{passes:2,empty:true}); fixture.assertNonfixture(); }
  catch(error) { cleanup=hash(error instanceof Error?error.message:"unknown cleanup failure");await writeFile(resolve(fixture.output,"private-cleanup-failure.txt"),error instanceof Error?error.stack??error.message:"unknown cleanup failure",{mode:0o600}); }
  const receipt={schemaVersion:1,runId:fixture.runId,runnerRunId,runnerNonce,startedAt:fixture.startedAt,sourceCommit:fixture.sourceCommit,sourceTree:fixture.sourceTree,runtimeSourceCommit:target.sourceCommit,productionInputHash:target.productionInputHash,origin,checks:fixture.checks,primaryErrorHash:primary,cleanupErrorHash:cleanup,ownerAcceptance:"manual_pending",browser:"Chromium",deviceScope:"viewport emulation only",unsupported:["Safari","Firefox","physical devices","full WCAG audit","Budget","Reports","monthly Dashboard"]};
  const path=resolve(fixture.output,"safe-checkpoints.json"); await writeFile(path,JSON.stringify(receipt,null,2)); await info.attach("ft17c-safe-checkpoints",{path,contentType:"application/json"});
  ensure(!primary&&!cleanup,`run-failure primary=${primary??"none"} cleanup=${cleanup??"none"}`);
}

async function runOwnedJourneys(f:ReconciliationFixture,page:Page) {
  const owner=await f.newIdentity(); await f.auth(page,owner,true);
  const tracking=new Date(Date.now()-2*86400000).toISOString().slice(0,10);
  const cash=await f.account(page,owner,"cash",BigInt("10000"),tracking,true),bank=await f.account(page,owner,"bank",BigInt("2000"),tracking);
  const unused=await f.account(page,owner,"unused",BigInt("700"),tracking);
  await uncertainBindingJourney(f,page,owner,tracking);
  await uiInstantGuardJourney(f,page,owner,cash);
  await page.goto(`/reconciliation?accountId=${cash.id}`);
  await expect(page.getByLabel("ยอดเงินจริง (บาท)",{exact:true})).toBeEnabled();
  await expect(page.getByLabel("บัญชี",{exact:true})).toContainText(`${f.marker} cash`);
  await page.getByRole("button",{name:"บันทึกการกระทบยอด",exact:true}).click();
  await expect(page.getByLabel("ยอดเงินจริง (บาท)",{exact:true})).toBeFocused();
  await expect(page.getByRole("alert").filter({hasText:"กรุณาตรวจข้อมูล"})).toBeVisible();
  f.checkpoint("ui.deep-link-validation-focus","https-browser",{activeOwnerSelection:true,requiredFocus:true});
  await viewportChecks(f,page,"form","บันทึกการกระทบยอด");
  const positiveAt=await fillReconciliation(page,"110.00",`${f.marker} positive`);
  const positiveFlow=await f.uiReconciliation(page,owner,cash,BigInt("11000"),`${f.marker} positive`,positiveAt);
  await page.getByRole("button",{name:"บันทึกการกระทบยอด",exact:true}).click(); await positiveFlow.committed;
  await expect(page.getByText("กระทบยอดสำเร็จ",{exact:true})).toBeVisible(); await positiveFlow.close();
  const positive=positiveFlow.planned(); ensure(positive.receipt.adjustment,"positive-row");
  await f.assertBalances(page,owner); await page.reload(); await f.assertBalances(page,owner);
  f.checkpoint("live.positive","https-browser",{singleLogicalRow:true,categoryNull:true,version:1,reload:true,independentOracle:true});

  await page.goto(`/reconciliation?accountId=${cash.id}`); const negativeAt=await fillReconciliation(page,"-5.00",`${f.marker} negative`);
  await expect(page.getByText("คำเตือน ยอดเงินจริงติดลบ",{exact:true})).toBeVisible();
  const loss=await f.uiReconciliation(page,owner,cash,BigInt("-500"),`${f.marker} negative`,negativeAt,true);
  await page.getByRole("button",{name:"บันทึกการกระทบยอด",exact:true}).click(); await loss.committed;
  await page.keyboard.press("Enter"); await expect(page.getByRole("button",{name:"กำลังบันทึก…",exact:true})).toBeDisabled();
  await page.getByRole("link",{name:"กลับหน้าบัญชี",exact:true}).click();await expect(page).toHaveURL(/\/settings\/accounts$/);await page.goBack();await expect(page).toHaveURL(/\/reconciliation\?accountId=/);
  await expect(page.getByLabel("ยอดเงินจริง (บาท)",{exact:true})).toHaveValue("-5.00");
  await page.goForward();await expect(page).toHaveURL(/\/settings\/accounts$/);await page.goBack();await expect(page).toHaveURL(/\/reconciliation\?accountId=/);ensure(loss.attempts.length===1,"double-submit-single-intent"); await loss.finish();
  await page.getByRole("button",{name:"ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม",exact:true}).click(); await expect(page.getByText("กระทบยอดสำเร็จ",{exact:true})).toBeVisible();
  ensure(Number(loss.attempts.length)===2 && JSON.stringify(loss.attempts[0])===JSON.stringify(loss.attempts[1]),"lost-response-frozen-retry");
  await loss.close(); const negative=loss.planned(); ensure(negative.receipt.adjustment,"negative-row"); await f.assertBalances(page,owner);
  f.checkpoint("live.negative","https-browser",{singleLogicalRow:true,categoryNull:true,version:1,negativeWarning:true,independentOracle:true});
  f.checkpoint("ui.loss-navigation-retry","controlled-delivery-loss",{actualPostCommit:true,sameKey:true,sameBody:true,sameResult:true,backForward:true,doubleSubmitFenced:true},["Only delivery was controlled; Go API and PostgreSQL committed the mutation."]);

  await page.getByRole("button",{name:"เริ่มกระทบยอดใหม่",exact:true}).click();
  const noopAt=await fillReconciliation(page,"-5.00",`${f.marker} noop`);
  const noopFlow=await f.uiReconciliation(page,owner,cash,BigInt("-500"),`${f.marker} noop`,noopAt,true);
  await page.getByRole("button",{name:"บันทึกการกระทบยอด",exact:true}).click(); await noopFlow.committed; await noopFlow.finish();
  const incomeCategories=await f.read(page,"/api/categories/income"),expenseCategories=await f.read(page,"/api/categories/expense");
  ensure(isIncomeCategoryList(incomeCategories)&&incomeCategories[0]&&isExpenseCategoryList(expenseCategories)&&expenseCategories[0],"category-contracts");
  const incomeCategory=incomeCategories[0].id,expenseCategory=expenseCategories[0].id;
  const noop=noopFlow.planned();
  await f.ordinary(page,owner,{id:"planned-income",owner:f.owner(owner).id,kind:"income",amount:BigInt("123"),at:noop.receipt.occurredAt,source:null,destination:cash.id,category:incomeCategory,reason:`${f.marker} later-income`,version:1,lifecycle:"active"});
  await page.getByRole("button",{name:"ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม",exact:true}).click(); await expect(page.getByText("ไม่ได้สร้าง Adjustment หรือรหัสธุรกรรม",{exact:true})).toBeVisible();
  ensure(noopFlow.attempts.length===2&&JSON.stringify(noopFlow.attempts[0])===JSON.stringify(noopFlow.attempts[1]),"noop-frozen-replay"); await noopFlow.close(); await f.assertBalances(page,owner);
  await expect(page.getByRole("region",{name:"ยอดปัจจุบัน"})).toContainText("−฿3.77");
  f.checkpoint("live.noop-ledger-change","https-api-db",{immutableReplay:true,resourceSQLNull:true,uiNoFakeId:true,currentDiffers:true});
  const unusedNoop=await f.reconcile(page,owner,unused,BigInt("700"),instant(new Date().toISOString()),`${f.marker} unused-noop`);
  ensure(unused.firstUsed==="never"&&unusedNoop.receipt.adjustment===null,"unused-noop-marker");
  const editUnused=await f.plan(owner,"PATCH",`/api/accounts/${unused.id}`,{name:`${f.marker} unused`,type:"cash",openingBalanceMinor:"701",trackingStartDate:tracking,version:1});
  ensure((await f.send(page,editUnused)).status===200,"noop-account-editable"); unused.opening=BigInt("701");unused.version=2;editUnused.outcome="bound";await f.journal();f.assertLedger(owner);
  f.checkpoint("live.noop-unused","https-api-db",{noRow:true,noUsageMarker:true,finalizedSQLNull:true,openingStillEditable:true});

  await historicalJourney(f,page,owner,cash,bank,incomeCategory,expenseCategory,tracking);
  await validationJourney(f,page,owner,cash,unused,tracking);
  await concurrentAndReasonJourney(f,page,owner,negative);
  await lifecycleJourney(f,page,owner,positive,negative,cash,tracking);
  await readJourney(f,page,owner,cash,bank);
  await recoveryJourney(f,page,owner,cash);
  await ownershipAndSessionJourney(f,page,owner,cash,negative,tracking);
  const storage=await page.evaluate(()=>{
    const empty=()=>localStorage.length===0&&sessionStorage.length===0;
    const before=empty();sessionStorage.setItem("ft17c-storage-negative-control",JSON.stringify({actualBalanceMinor:"123",version:1,reason:"ไม่มี marker"}));const negativeRefused=!empty();sessionStorage.removeItem("ft17c-storage-negative-control");return {before,negativeRefused,after:empty()};
  });
  ensure(storage.before&&storage.negativeRefused&&storage.after,"financial-storage-absent");f.checkpoint("ui.private-storage","https-browser",{bothPersistentStoresEmpty:true,nonMarkerFinancialNegativeControlRefused:true,financialStorageAbsent:true,automaticCaptureDisabled:true});
}

async function fillReconciliation(page:Page,actual:string,reason:string) {
  const chosen=new Date(Date.now()-30_000),wall=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(chosen).replace(" ","T");
  const expectedAt=instant(`${wall}+07:00`);
  await chooseDate(page,page.getByLabel("วันที่ (Asia/Bangkok)",{exact:true}),wall.slice(0,10));await chooseTime(page,page.getByLabel("เวลา (Asia/Bangkok)",{exact:true}),wall.slice(11));
  await page.getByLabel("ยอดเงินจริง (บาท)",{exact:true}).fill(actual);await page.getByLabel("เหตุผล",{exact:true}).fill(reason);return expectedAt;
}

async function uncertainBindingJourney(f:ReconciliationFixture,page:Page,owner:Identity,tracking:string) {
  const name=`${f.marker} recovery`,intent=await f.plan(owner,"POST","/api/accounts",{name,type:"cash",openingBalanceMinor:"900",trackingStartDate:tracking},null,null,{kind:"account",name,opening:"900",tracking,onboarding:false});
  ensure((await f.send(page,intent)).status===201,"interrupted-account-committed");ensure(intent.outcome==="planned"&&intent.resource===null,"account-before-bind-interruption");await f.recoverPlannedCreates(owner);const recovered=f.accounts.find((account)=>account.id===intent.resource);ensure(recovered,"recovered-planned-account");
  for(const actual of [BigInt("900"),BigInt("901")]) {
    const planned=await f.reconcilePlan(owner,recovered,actual,instant(new Date().toISOString()),`${f.marker} recovery-${actual.toString()}`);
    const wire=await f.send(page,planned.intent);ensure(wire.status===(actual===BigInt("900")?200:201)&&planned.intent.outcome==="planned","interrupted-reconciliation-committed-before-bind");await f.recoverPlannedCreates(owner);f.assertLedger(owner);
  }
  await recoveryRowNegativeControls(f,page,owner,recovered);
  const unforwarded=await f.plan(owner,"POST",`/api/accounts/${recovered.id}/reconciliations`,{actualBalanceMinor:"901",occurredAt:isoInstant(instant(new Date().toISOString())),reason:`${f.marker} unforwarded`},"reconcile_account",null,{kind:"reconciliation",receipt:planReconciliation(recovered,f.entries,BigInt("901"),instant(new Date().toISOString())),reason:`${f.marker} unforwarded`,accountId:recovered.id});
  const unchanged=f.ownerFingerprint(owner);await f.recoverPlannedCreates(owner);ensure(unforwarded.outcome==="rejected"&&f.ownerFingerprint(owner)===unchanged,"unforwarded-ui-plan-has-no-claim");
  const observation=f.cleanupObservation(owner),manifest=f.owner(owner).manifest;
  for(const corrupt of [{...observation,owner:observation.owner?{...observation.owner,email:"different@example.com"}:null},{...observation,accounts:[...observation.accounts,randomUUID()]},{...observation,claims:[...observation.claims,{owner:f.owner(owner).id,operation:"reconcile_account",key:randomUUID(),resource:null,finalized:true}]}]) {
    let refused=false;try{assertCleanupScope(manifest,corrupt);}catch{refused=true;}ensure(refused,"real-snapshot-cleanup-negative-control");
  }
  f.checkpoint("fixture.uncertain-write-recovery","fixture-isolation",{actualAccountCommitBeforeBind:true,actualCreatedAndNoopCommitBeforeBind:true,exactRequestHashAndRows:true,wrongTupleExtraResourceClaimRefused:true});
}

async function recoveryRowNegativeControls(f:ReconciliationFixture,page:Page,owner:Identity,account:AccountExpectation) {
  const planned=await f.reconcilePlan(owner,account,BigInt("902"),instant(new Date().toISOString()),`${f.marker} recovery-row-guard`);
  ensure((await f.send(page,planned.intent)).status===201,"row-guard-actual-unbound-commit");ensure(planned.intent.key,"row-guard-key");
  const resource=z.uuid().parse(f.sql(`SELECT resource_id::text FROM idempotency_records WHERE user_id=${literal(f.owner(owner).id)} AND operation='reconcile_account' AND idempotency_key=${literal(planned.intent.key)};`));
  const state=()=>hash(JSON.stringify({intent:planned.intent,manifest:f.owner(owner).manifest,entries:f.entries,accounts:f.accounts},(_key,value)=>typeof value==="bigint"?value.toString():value));
  const before=state(),normalRows=f.rows.bind(f);
  const fault=await f.plan(owner,"SQL",`fixture/${resource}/amount-negative-control`,{expectedAmount:"1",corruptedAmount:"2"});
  f.sql(`UPDATE transactions SET amount_minor=2 WHERE id=${literal(resource)} AND user_id=${literal(f.owner(owner).id)} AND amount_minor=1;`);
  try {const database=f.ownerFingerprint(owner);let refused=false;try{await f.recoverPlannedCreates(owner);}catch(error){refused=error instanceof Error&&error.message==="row content mismatch";}ensure(refused&&state()===before&&f.ownerFingerprint(owner)===database,"recovered-sql-amount-mismatch-refused-without-binding");}
  finally {ensure(f.sql(`WITH restored AS (UPDATE transactions SET amount_minor=1 WHERE id=${literal(resource)} AND user_id=${literal(f.owner(owner).id)} AND amount_minor=2 RETURNING id) SELECT count(*) FROM restored;`)==="1","row-guard-exact-restore");fault.outcome="bound";await f.journal();}
  const alternative=f.accounts.find((item)=>item.owner===account.owner&&item.id!==account.id);ensure(alternative,"row-guard-other-owned-account");
  const category=z.uuid().parse(f.owner(owner).manifest.categories[0]);
  for(const change of [{amount:"2"},{destination:alternative.id},{at:isoInstant(planned.receipt.occurredAt+BigInt("1"))},{category},{version:2},{deleted:true}]) {
    f.rows=(identity)=>normalRows(identity).map((row)=>row.id===resource?{...row,...change}:row);
    try {let refused=false;try{await f.recoverPlannedCreates(owner);}catch(error){refused=error instanceof Error&&error.message==="row content mismatch";}ensure(refused&&state()===before,"recovered-row-shape-refused-without-binding");}finally{f.rows=normalRows;}
  }
  await f.recoverPlannedCreates(owner);f.assertLedger(owner);
  f.checkpoint("fixture.recovery-row-guard","fixture-isolation",{actualSqlAmountMismatchRefused:true,amountAccountTimeCategoryVersionDeletedRefused:true,refusalLeavesManifestAndIntentUnchanged:true});
}

async function uiInstantGuardJourney(f:ReconciliationFixture,page:Page,owner:Identity,account:AccountExpectation) {
  const expectedAt=instant(new Date(Date.now()-60_000).toISOString()),wrongAt=isoInstant(expectedAt+BigInt("1")),path=`/api/accounts/${account.id}/reconciliations`,pattern=`**${path}`;
  const intent=await f.plan(owner,"POST",path,{actualBalanceMinor:"10000",occurredAt:wrongAt,reason:`${f.marker} outgoing-time-negative-control`},"reconcile_account",randomUUID());
  const before=f.ownerFingerprint(owner);let refused=false,forwarded=false;
  const handler=async(route:Route)=>{const command=z.object({occurredAt:z.string()}).parse(JSON.parse(route.request().postData()??"null"));try{assertUIInstant(expectedAt,command.occurredAt);}catch(error){refused=error instanceof Error&&error.message==="FT17C assertion declared-ui-instant";await route.abort("failed");return;}forwarded=true;await route.continue();};
  await page.route(pattern,handler);let networkRejected=false;try{await f.send(page,intent);}catch{networkRejected=true;}finally{await page.unroute(pattern,handler);}
  ensure(refused&&!forwarded&&networkRejected&&f.ownerFingerprint(owner)===before,"wrong-ui-instant-refused-before-forward");intent.outcome="rejected";await f.journal();f.checkpoint("fixture.ui-time-guard","fixture-isolation",{declaredBeforeSubmit:true,incorrectOutgoingMicrosecondRejected:true,disagreement:"declared-ui-instant",apiForwarded:false,ledgerAndClaimsUnchanged:true});
}

async function viewportChecks(f:ReconciliationFixture,page:Page,state:string,buttonName:string) {
  for(const width of [320,390,768,1440]) for(const theme of ["light","dark"]) {
    await page.setViewportSize({width,height:900});await page.evaluate((theme)=>{document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle("dark",theme==="dark");},theme);
    const button=page.getByRole("button",{name:buttonName,exact:true});await button.scrollIntoViewIfNeeded();await button.focus();await page.keyboard.press("Shift+Tab");await page.keyboard.press("Tab");
    const metrics=await page.evaluate(()=>{const focused=document.activeElement,bounds=focused?.getBoundingClientRect(),dock=document.querySelector('nav[aria-label="เมนูหลัก"]')?.getBoundingClientRect();return {noOverflow:document.documentElement.scrollWidth<=innerWidth,focusVisible:Boolean(focused?.matches(":focus-visible")),dockClear:!dock||!bounds||innerWidth>=768||bounds.bottom<=dock.top||bounds.top>=dock.bottom,noOverlay:!document.querySelector('[data-slot="dialog-overlay"]')};});
    ensure(Object.values(metrics).every(Boolean),"viewport-controls");
    const filename=`${state}-${width}-${theme}.png`;await mkdir(resolve(f.output,"screenshots"),{recursive:true});await page.locator("main").screenshot({path:resolve(f.output,"screenshots",filename)});
    f.checkpoint(`ui.viewport.${state}.${width}.${theme}`,"https-browser",{...metrics,width,theme},["Chromium viewport emulation, not physical devices or Safari."]);
  }
  await page.setViewportSize({width:390,height:900});
}

async function historicalJourney(f:ReconciliationFixture,page:Page,owner:Identity,cash:AccountExpectation,bank:AccountExpectation,incomeCategory:string,expenseCategory:string,tracking:string) {
  const at=instant(`${tracking}T12:00:00.123456Z`)+BigInt("86400000000");
  const ordinary=async(kind:"income"|"expense"|"transfer",amount:bigint,time:bigint,source:string|null,destination:string|null,category:string|null,label:string)=>{
    const base={id:`planned-${label}`,owner:f.owner(owner).id,amount,at:time,reason:`${f.marker} history-${label}`,version:1,lifecycle:"active"} satisfies Omit<ExpectedEntry,"kind"|"source"|"destination"|"category">;
    if(kind==="income") {ensure(destination&&category,"history-income-input");return f.ordinary(page,owner,{...base,kind,source:null,destination,category});}
    if(kind==="expense") {ensure(source&&category,"history-expense-input");return f.ordinary(page,owner,{...base,kind,source,destination:null,category});}
    ensure(source&&destination,"history-transfer-input");return f.ordinary(page,owner,{...base,kind,source,destination,category:null});
  };
  await f.reconcile(page,owner,cash,BigInt("10005"),at-BigInt("2"),`${f.marker} prior-positive`);
  await f.reconcile(page,owner,cash,BigInt("9999"),at-BigInt("1"),`${f.marker} prior-negative`);
  await ordinary("income",BigInt("100"),at-BigInt("1"),null,cash.id,incomeCategory,"before");
  await ordinary("expense",BigInt("20"),at,cash.id,null,expenseCategory,"equal");
  await ordinary("transfer",BigInt("30"),at,cash.id,bank.id,null,"transfer-out");
  await ordinary("transfer",BigInt("40"),at,bank.id,cash.id,null,"transfer-in");
  await ordinary("income",BigInt("700"),at+BigInt("1"),null,cash.id,incomeCategory,"after");
  const deleted=await ordinary("income",BigInt("800"),at,null,cash.id,incomeCategory,"deleted");
  const deletion=await f.delete(page,owner,deleted);
  const history=await f.reconcile(page,owner,cash,BigInt("9800"),at,`${f.marker} historical-count`);
  ensure(history.receipt.calculated===BigInt("10089")&&history.receipt.difference===BigInt("-289"),"declared-history-serial-model");
  const current=balanceAt(cash,f.entries,instant(new Date().toISOString()));ensure(current!==history.receipt.actual,"history-current-distinct");
  await f.assertBalances(page,owner);await page.reload();await f.assertBalances(page,owner);
  f.checkpoint("live.history","https-api-db",{beforeEqualAfter:true,priorBothSigns:true,bothTransferDirections:true,deletedExcluded:true,asOfTarget:true,currentDiffers:true,microseconds:true,reload:true});
  await f.undo(page,owner,deletion);
}

async function validationJourney(f:ReconciliationFixture,page:Page,owner:Identity,cash:AccountExpectation,unused:AccountExpectation,tracking:string) {
  const now=isoInstant(instant(new Date().toISOString()));
  const base={actualBalanceMinor:"0",occurredAt:now,reason:`${f.marker} validation`};
  const changes=[...(["1.00","1e3","+1","9223372036854775808","-9223372036854775809"] .map((actualBalanceMinor)=>({actualBalanceMinor}))),{reason:""},{reason:"  "},{reason:"ก".repeat(501)},{occurredAt:isoInstant(cash.trackingStart-BigInt("1"))},{occurredAt:isoInstant(instant(now)+BigInt("360000000"))}];
  for(const change of changes) {
    const before=f.ownerFingerprint(owner),intent=await f.plan(owner,"POST",`/api/accounts/${cash.id}/reconciliations`,{...base,...change},"reconcile_account",randomUUID());
    const wire=await f.send(page,intent);ensure(wire.status===422,"validation-rejected");intent.outcome="rejected";await f.journal();ensure(f.ownerFingerprint(owner)===before,"invalid-no-financial-or-claim-delta");
  }
  const zero=await f.account(page,owner,"zero",BigInt("0"),tracking);
  await f.reconcile(page,owner,zero,BigInt("0"),instant(now),"ก".repeat(500));
  await f.reconcile(page,owner,zero,BigInt("-1"),instant(now),`${f.marker} valid-negative`);
  for(const [alias,bound] of [["maximum",(BigInt("1")<<BigInt("63"))-BigInt("1")],["minimum",-(BigInt("1")<<BigInt("63"))]] as const) {
    const account=await f.account(page,owner,alias,bound,tracking);await f.reconcile(page,owner,account,bound,instant(now),`${f.marker} bound-noop`);
    const before=f.ownerFingerprint(owner),intent=await f.plan(owner,"POST",`/api/accounts/${account.id}/reconciliations`,{...base,actualBalanceMinor:(bound===-(BigInt("1")<<BigInt("63"))?(BigInt("1")<<BigInt("63"))-BigInt("1"):-(BigInt("1")<<BigInt("63"))).toString()},"reconcile_account",randomUUID());
    ensure((await f.send(page,intent)).status===422,"overflow-rejected");intent.outcome="rejected";await f.journal();ensure(f.ownerFingerprint(owner)===before,"overflow-no-partial-writes");
  }
  await f.reconcile(page,owner,unused,BigInt("701"),unused.trackingStart,`${f.marker} tracking-midnight`);
  await f.reconcile(page,owner,unused,BigInt("701"),instant(now)+BigInt("240000000"),`${f.marker} near-future`);
  f.checkpoint("live.validation","https-api-db",{actualInt64Bounds:true,zeroAndNegative:true,malformedPrecisionRejected:true,unicode500Accepted501Rejected:true,trackingBangkokMidnight:true,liveNearFarFuture:true,invalidZeroDelta:true},["Exact +5 minutes and +1 microsecond are controlled-clock native PostgreSQL proofs, not network timing claims."]);
}

async function concurrentAndReasonJourney(f:ReconciliationFixture,page:Page,owner:Identity,original:PlannedReconciliation) {
  ensure(original.receipt.adjustment,"created-original");const entry=f.entries.find((row)=>row.id===original.receipt.adjustment?.id);ensure(entry,"reason-entry");
  const retry=await f.reconcilePlan(owner,original.account,balanceAt(original.account,f.entries,instant(new Date().toISOString()))+BigInt("17"),instant(new Date().toISOString()),`${f.marker} concurrent`);
  const responses=await Promise.all([f.send(page,retry.intent),f.send(page,retry.intent)]);ensure(responses[0].status===201&&JSON.stringify(responses[0])===JSON.stringify(responses[1]),"live-concurrent-same-intent");await f.bindReconciliation(owner,retry,responses[0]);
  const before=f.ownerFingerprint(owner),changed=await f.plan(owner,"POST",original.intent.path,{...z.object({actualBalanceMinor:z.string(),occurredAt:z.string(),reason:z.string()}).parse(original.intent.body),reason:`${f.marker} changed-body`},"reconcile_account",original.intent.key);
  const conflict=await f.send(page,changed);ensure(conflict.status===409&&z.object({code:z.literal("IDEMPOTENCY_CONFLICT")}).safeParse(conflict.payload).success,"changed-body409");changed.outcome="rejected";await f.journal();ensure(f.ownerFingerprint(owner)===before,"changed-body-zero-delta");
  f.checkpoint("live.concurrent-retry-conflict","https-api-db",{sameKeyBodyTwice:true,oneMutation:true,changedBody409:true,noChangedBodyDelta:true});
  const reasonA=`${f.marker} concurrent-A`,reasonB=`${f.marker} concurrent-B`,version=entry.version;
  const a=await f.plan(owner,"PATCH",`/api/transactions/${entry.id}/adjustment-reason`,{reason:reasonA,version}),b=await f.plan(owner,"PATCH",a.path,{reason:reasonB,version});
  const edits=await Promise.all([f.send(page,a),f.send(page,b)]);ensure(edits.filter((wire)=>wire.status===200).length===1&&edits.filter((wire)=>wire.status===409).length===1,"concurrent-reason-winner");
  const winner=edits[0].status===200?reasonA:reasonB;entry.reason=winner;entry.version=version+1;a.outcome=edits[0].status===200?"bound":"rejected";b.outcome=edits[1].status===200?"bound":"rejected";await f.journal();f.assertLedger(owner);
  const loser=edits.find((wire)=>wire.status===409);ensure(loser&&z.object({code:z.literal("RESOURCE_CONFLICT"),currentVersion:z.literal(version+1),currentTransaction:z.object({id:z.literal(entry.id),note:z.literal(winner),version:z.literal(version+1)})}).safeParse(loser.payload).success,"reason-latest-conflict");
  await f.replay(page,original);
  for(const field of [{amountMinor:"1"},{accountId:original.account.id},{type:"income"},{occurredAt:isoInstant(entry.at)}]) {
    const snapshot=f.ownerFingerprint(owner),intent=await f.plan(owner,"PATCH",a.path,{reason:`${f.marker} forbidden`,version:entry.version,...field});ensure((await f.send(page,intent)).status===400,"reason-forbidden-field");intent.outcome="rejected";await f.journal();ensure(f.ownerFingerprint(owner)===snapshot,"forbidden-zero-delta");
  }
  const conversion=await f.plan(owner,"PATCH",`/api/transactions/${entry.id}`,{type:"income",amountMinor:entry.amount.toString(),destinationAccountId:original.account.id,occurredAt:isoInstant(entry.at),version:entry.version});
  ensure((await f.send(page,conversion)).status===422,"conversion-rejected");conversion.outcome="rejected";await f.journal();f.assertLedger(owner);
  await page.goto(`/transactions/${entry.id}/edit`);await expect(page.getByLabel("เหตุผล",{exact:true})).toBeEnabled();
  ensure(await page.getByRole("combobox").count()===0&&await page.getByLabel("จำนวนเงิน (บาท)",{exact:true}).count()===0,"reason-ui-immutable-fields");
  const draft=`${f.marker} retained-draft`;await page.getByLabel("เหตุผล",{exact:true}).fill(draft);
  await f.editReason(page,owner,entry,`${f.marker} external-newer`);
  const stale=await f.plan(owner,"PATCH",a.path,{reason:draft,version:entry.version-1});
  await page.getByRole("button",{name:"บันทึกเหตุผล",exact:true}).click();await expect(page.getByText("ข้อมูลล่าสุดเปลี่ยนแล้ว",{exact:true})).toBeVisible();await expect(page.getByLabel("เหตุผล",{exact:true})).toHaveValue(draft);stale.outcome="rejected";await f.journal();
  await viewportChecks(f,page,"reason-conflict","บันทึกเหตุผล");
  await page.getByRole("button",{name:"ใช้ version ล่าสุดและเก็บเหตุผลที่กรอก",exact:true}).click();
  const save=await f.plan(owner,"PATCH",a.path,{reason:draft,version:entry.version});const response=page.waitForResponse((value)=>value.url().endsWith(a.path)&&value.request().method()==="PATCH");
  await page.getByRole("button",{name:"บันทึกเหตุผล",exact:true}).focus();await page.keyboard.press("Enter");ensure((await response).status()===200,"reason-keyboard-save");entry.reason=draft;entry.version++;save.outcome="bound";await f.journal();await expect(page).toHaveURL(/\/transactions(?:\?|$)/);f.assertLedger(owner);await f.replay(page,original);
  f.checkpoint("live.reason-edit-conflict","https-api-db",{oneWinnerOne409:true,latestVersion:true,immutableFinancialFields:true,exactVersionIncrement:true,forbiddenFields:true,conversionRejected:true,originalReplay:true});
  f.checkpoint("ui.reason-conflict","https-browser",{savedIdentity:true,noFinancialControls:true,losingDraftRetained:true,explicitLatestChoice:true,keyboardSave:true});
}

async function lifecycleJourney(f:ReconciliationFixture,page:Page,owner:Identity,positive:PlannedReconciliation,negative:PlannedReconciliation,cash:AccountExpectation,tracking:string) {
  const positiveEntry=f.entries.find((row)=>row.id===positive.receipt.adjustment?.id),negativeEntry=f.entries.find((row)=>row.id===negative.receipt.adjustment?.id);ensure(positiveEntry&&negativeEntry,"lifecycle-planned-rows");
  const positiveDeletion=await f.delete(page,owner,positiveEntry);await f.assertBalances(page,owner);await f.replay(page,positive);await f.undo(page,owner,positiveDeletion);await f.replay(page,positive);
  await page.goto(`/transactions/${negativeEntry.id}/edit`);await expect(page.getByRole("button",{name:"ลบ Adjustment ที่บันทึก",exact:true})).toBeEnabled();
  const deleteIntent=await f.plan(owner,"DELETE",`/api/transactions/${negativeEntry.id}`,{version:negativeEntry.version});
  const deleteResponse=page.waitForResponse((response)=>response.url().endsWith(deleteIntent.path)&&response.request().method()==="DELETE");
  await page.getByRole("button",{name:"ลบ Adjustment ที่บันทึก",exact:true}).focus();await page.keyboard.press("Enter");
  await expect(page.getByRole("button",{name:"ยกเลิก",exact:true})).toBeFocused();await page.keyboard.press("Tab");await expect(page.getByRole("button",{name:"ยืนยันลบ",exact:true})).toBeFocused();await page.keyboard.press("Enter");const deletedResponse=await deleteResponse;ensure(deletedResponse.status()===200,"ui-delete");const uiDeleted=f.bindDeletion(owner,negativeEntry,await deletedResponse.json());deleteIntent.outcome="bound";await f.journal();f.assertLedger(owner);await f.replay(page,negative);
  const undo=page.locator(`button[aria-describedby="undo-summary-${negativeEntry.id}"]`);await expect(undo).toBeEnabled();
  await f.reconcile(page,owner,cash,BigInt("0"),instant(new Date().toISOString()),`${f.marker} after-delete`);await f.assertBalances(page,owner);
  const undoIntent=await f.plan(owner,"POST","/api/transactions/undo",{undoToken:uiDeleted.undoToken});
  const undoResponse=page.waitForResponse((response)=>response.url().endsWith(undoIntent.path)&&response.request().method()==="POST");await undo.focus();await page.keyboard.press("Enter");const restoredResponse=await undoResponse;ensure(restoredResponse.status()===200&&z.object({undoToken:z.literal(uiDeleted.undoToken)}).safeParse(JSON.parse(restoredResponse.request().postData()??"null")).success,"ui-undo-declared-capability");negativeEntry.lifecycle="active";negativeEntry.version++;f.deletions.delete(negativeEntry.id);undoIntent.outcome="bound";await f.journal();f.assertLedger(owner);await f.assertBalances(page,owner);await f.replay(page,negative);await page.reload();await f.assertBalances(page,owner);
  f.checkpoint("live.delete-undo","https-browser",{bothSigns:true,ordinaryAdditiveUndoAfterNewReconciliation:true,exactVersions:true,keyboardDeleteUndo:true,reload:true,originalReplayAfterEveryStage:true});

  const markerAccount=await f.account(page,owner,"first-used",BigInt("100"),tracking);
  const marked=await f.reconcile(page,owner,markerAccount,BigInt("101"),instant(new Date().toISOString()),`${f.marker} first-adjustment`);ensure(marked.receipt.adjustment,"marker-adjustment");
  const markedEntry=f.entries.find((row)=>row.id===marked.receipt.adjustment?.id);ensure(markedEntry,"marker-entry");
  const denied=async()=>{
    for(const change of [{openingBalanceMinor:"102"},{trackingStartDate:new Date(Date.now()-86400000).toISOString().slice(0,10)}]) {
      const before=f.ownerFingerprint(owner),intent=await f.plan(owner,"PATCH",`/api/accounts/${markerAccount.id}`,{name:`${f.marker} first-used`,type:"cash",openingBalanceMinor:"100",trackingStartDate:tracking,version:1,...change});
      ensure((await f.send(page,intent)).status===422,"first-used-financial-fields-locked");intent.outcome="rejected";await f.journal();ensure(f.ownerFingerprint(owner)===before,"locked-account-zero-delta");
    }
  };
  await denied();
  const expired=await f.delete(page,owner,positiveEntry),markerExpired=await f.delete(page,owner,markedEntry);
  await expect.poll(()=>Date.now()*1000>Number(expired.expiresAt)&&Date.now()*1000>Number(markerExpired.expiresAt),{timeout:15_000,intervals:[100,250,500]}).toBe(true);
  await f.undo(page,owner,expired,410);await f.replay(page,positive);
  await expect.poll(()=>f.sql(`SELECT count(*) FROM transactions WHERE id IN (${literal(positiveEntry.id)},${literal(markedEntry.id)});`),{timeout:75_000,intervals:[250,500,1000]}).toBe("0");
  for(const entry of [positiveEntry,markedEntry]) {entry.lifecycle="purged";const manifest=f.owner(owner).manifest;manifest.entries=manifest.entries.filter((id)=>id!==entry.id);}await f.journal();f.assertLedger(owner);await f.replay(page,positive);await f.replay(page,marked);await denied();
  f.checkpoint("live.expiry-worker-replay","https-api-db",{actualTenSecondExpiry:true,undo410:true,actualWorkerPhysicalPurge:true,metadataReplayAfterPurge:true});
  f.checkpoint("live.first-used-lock","https-api-db",{adjustmentFirstUse:true,openingLocked:true,trackingLocked:true,markerSurvivesDeleteAndPurge:true,noOpControlEditable:true});
}

async function readJourney(f:ReconciliationFixture,page:Page,owner:Identity,cash:AccountExpectation,bank:AccountExpectation) {
  const active=f.entries.filter((row)=>row.kind==="adjustment"&&row.lifecycle==="active"&&row.owner===f.owner(owner).id),increase=active.find((row)=>row.destination===cash.id),decrease=active.find((row)=>row.source===cash.id);ensure(increase&&decrease,"read-both-signs");
  const result=await f.read(page,`/api/transactions?type=adjustment&search=${encodeURIComponent(f.marker)}&pageSize=100`);ensure(isTransactionPage(result),"adjustment-list-contract");
  ensure(result.items.length===active.length&&result.items.every((row)=>row.type==="adjustment"&&row.categoryId===null),"read-adjustment-classification");
  for(const entry of active) {const row=result.items.find((item)=>item.id===entry.id);ensure(row&&row.note===entry.reason&&row.amountMinor===entry.amount.toString()&&row.sourceAccountId===entry.source&&row.destinationAccountId===entry.destination,"read-row-exact");}
  for(const kind of ["income","expense"]) {const values=await f.read(page,`/api/transactions?type=${kind}&pageSize=100`);ensure(isTransactionPage(values)&&values.items.every((row)=>row.type===kind),"adjustment-excluded-income-expense");}
  const recent=z.array(z.object({id:z.uuid(),type:z.string(),sourceAccountId:z.uuid().nullable(),destinationAccountId:z.uuid().nullable(),note:z.string().nullable(),amountMinor:z.string()})).parse(await f.read(page,"/api/transactions/recent"));
  const expectedRecent=f.entries.filter((entry)=>entry.owner===f.owner(owner).id&&entry.lifecycle==="active").sort((left,right)=>left.at!==right.at?(left.at>right.at?-1:1):(left.id>right.id?-1:left.id<right.id?1:0)).slice(0,20);
  ensure(JSON.stringify(recent.map((row)=>row.id))===JSON.stringify(expectedRecent.map((row)=>row.id))&&recent.some((row)=>row.type==="adjustment"),"recent-complete-declared-ordered-set");
  for(const row of recent) {const expected=f.entries.find((entry)=>entry.id===row.id);ensure(expected&&expected.kind===row.type&&expected.reason===row.note&&expected.source===row.sourceAccountId&&expected.destination===row.destinationAccountId&&expected.amount.toString()===row.amountMinor,"recent-exact-ledger");}
  await page.goto("/transactions/new");await expect(page.getByRole("heading",{name:"รายการล่าสุด",exact:true})).toBeVisible();const recentRegion=page.getByRole("region",{name:"รายการล่าสุด",exact:true});
  for(const entry of [increase,decrease]) {ensure(expectedRecent.some((row)=>row.id===entry.id),"recent-planned-both-signs");const row=recentRegion.locator("li").filter({has:page.getByText(entry.reason??"",{exact:true})});await expect(row).toContainText(entry.destination?"+฿":"−฿");}
  await page.goto(`/transactions?type=adjustment&search=${encodeURIComponent(f.marker)}`);await expect(page.getByRole("heading",{name:"ผลการค้นหา",exact:true})).toBeVisible();await expect(page.getByText(increase.reason??"",{exact:true})).toBeVisible();await expect(page.getByText(decrease.reason??"",{exact:true})).toBeVisible();
  const increasing=page.locator("li").filter({has:page.getByText(increase.reason??"",{exact:true})}),decreasing=page.locator("li").filter({has:page.getByText(decrease.reason??"",{exact:true})});await expect(increasing).toContainText("+฿");await expect(decreasing).toContainText("−฿");
  await page.getByLabel("ค้นหาในหมายเหตุ",{exact:true}).fill(increase.reason??"");await page.getByRole("button",{name:"ค้นหาและกรอง",exact:true}).click();await expect(page.getByText(increase.reason??"",{exact:true})).toBeVisible();await expect(page.getByText(decrease.reason??"",{exact:true})).toHaveCount(0);await page.reload();await f.assertBalances(page,owner);
  const archivePlan=await f.plan(owner,"SQL",`fixture/account/${bank.id}/archive`,{archived:true});f.sql(`UPDATE accounts SET archived_at=clock_timestamp() WHERE id=${literal(bank.id)} AND user_id=${literal(f.owner(owner).id)};`);archivePlan.outcome="bound";f.archived.add(bank.id);await f.journal();
  const transfer=f.entries.find((row)=>row.kind==="transfer"&&row.destination===bank.id);ensure(transfer,"archived-transfer");
  const detail=await f.read(page,`/api/transactions/${transfer.id}`);ensure(isTransactionDetail(detail)&&detail.destinationAccountArchived,"archived-detail-flag");
  await page.goto(`/transactions?accountId=${bank.id}`);await expect(page.locator("main")).toHaveCount(1);await expect(page.locator("main")).toContainText(`${f.marker} bank (เก็บถาวร)`);await expect(page.getByLabel("บัญชี",{exact:true})).toContainText("เก็บถาวร");
  f.checkpoint("live.read-list-recent-detail","https-api-db",{signReasonExact:true,fullList:true,recent:true,typeFilter:true,search:true,detail:true,incomeExpenseExcluded:true,reload:true});
  f.checkpoint("ui.read-search-archived","https-browser",{positiveAndNegativeSigns:true,reasonSearch:true,archivedListAndFilterLabels:true,archivedDetailFlag:true},["Recent and reason editor have no archived suffix contract.","Budget, Reports and monthly Dashboard are not implemented and are outside this proof."]);
}

async function recoveryJourney(f:ReconciliationFixture,page:Page,owner:Identity,cash:AccountExpectation) {
  await page.goto(`/reconciliation?accountId=${cash.id}`);const savedAt=await fillReconciliation(page,"0",`${f.marker} saved-read-failure`);
  let failReads=true,posts=0;
  const failRead=async(route:Route)=>{if(route.request().method()==="GET"&&failReads) await route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({code:"UNAVAILABLE",message:"unavailable",fieldErrors:{},requestId:"ft17c-controlled-read"})});else await route.continue();};
  const counter=(request:import("@playwright/test").Request)=>{if(request.method()==="POST"&&request.url().endsWith(`/api/accounts/${cash.id}/reconciliations`))posts++;};page.on("request",counter);
  await page.route("**/api/accounts",failRead);const flow=await f.uiReconciliation(page,owner,cash,BigInt("0"),`${f.marker} saved-read-failure`,savedAt);await page.getByRole("button",{name:"บันทึกการกระทบยอด",exact:true}).click();await flow.committed;await expect(page.getByText("บันทึกสำเร็จแล้ว แต่โหลดข้อมูลล่าสุดไม่ได้",{exact:true})).toBeVisible();const before=posts;failReads=false;await page.unroute("**/api/accounts",failRead);await page.getByRole("button",{name:"โหลดข้อมูลอีกครั้ง",exact:true}).first().focus();await page.keyboard.press("Enter");await expect(page.getByText("บันทึกสำเร็จแล้ว แต่โหลดข้อมูลล่าสุดไม่ได้",{exact:true})).toHaveCount(0);ensure(posts===before,"read-repair-no-post");await flow.close();page.off("request",counter);await f.assertBalances(page,owner);
  f.checkpoint("ui.saved-read-repair","controlled-ui-response",{actualCommittedSave:true,controlledGet503:true,readsOnlyRepair:true,keyboardRecovery:true,noDuplicateMutation:true});
  await page.getByRole("button",{name:"เริ่มกระทบยอดใหม่",exact:true}).click();const refreshAt=await fillReconciliation(page,"1.00",`${f.marker} refresh-unknown`);
  const loss=await f.uiReconciliation(page,owner,cash,BigInt("100"),`${f.marker} refresh-unknown`,refreshAt,true);await page.getByRole("button",{name:"บันทึกการกระทบยอด",exact:true}).click();await loss.committed;await loss.finish();await expect(page.getByRole("button",{name:"ตรวจผล / ลองอีกครั้งด้วยคำขอเดิม",exact:true})).toBeVisible();let beforeUnload=false;page.once("dialog",async(dialog)=>{beforeUnload=true;await dialog.accept();});await page.reload();await expect(page.getByLabel("ยอดเงินจริง (บาท)",{exact:true})).toHaveValue("");ensure(loss.attempts.length===1,"refresh-does-not-post");await loss.close();await f.assertBalances(page,owner);
  f.checkpoint("ui.unknown-document-reset","controlled-delivery-loss",{actualCommit:true,documentReloadClearsMemory:true,noAutomaticPost:true,beforeUnloadObserved:beforeUnload});
  await page.goto(`/reconciliation?accountId=invalid&accountId=${cash.id}`);await expect(page.getByText("บัญชีจากลิงก์ใช้ไม่ได้",{exact:true})).toBeVisible();await expect(page.getByLabel("บัญชี",{exact:true})).toContainText("เลือกบัญชี");
  f.checkpoint("ui.invalid-selection","https-browser",{invalidDuplicateNeverFallsBack:true});
}

async function ownershipAndSessionJourney(f:ReconciliationFixture,page:Page,owner:Identity,cash:AccountExpectation,original:PlannedReconciliation,tracking:string) {
  const foreign=await f.newIdentity();const source=f.owner(owner);
  f.sql(`INSERT INTO users(username,email,email_normalized,password_hash) SELECT ${literal(foreign.username)},${literal(foreign.email)},${literal(foreign.email)},password_hash FROM users WHERE id=${literal(source.id)} AND username=${literal(owner.username)} AND email=${literal(owner.email)};`);foreign.password=owner.password;await f.journal();await f.bindOwner(foreign);
  const browser=page.context().browser();ensure(browser,"browser-context-owner");const context=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true,timezoneId:"Asia/Bangkok"});
  try {
    const second=await context.newPage();await f.auth(second,foreign,false);const foreignAccount=await f.account(second,foreign,"foreign",BigInt("300"),tracking,true);ensure(original.receipt.adjustment,"foreign-record-reference");
    const id=original.receipt.adjustment.id,version=f.entries.find((entry)=>entry.id===id)?.version;ensure(version,"foreign-row-version");
    const assertDenied=async(actor:Page,identity:Identity,method:string,path:string,body:unknown,status:number,csrf=true)=>{const before=[f.ownerFingerprint(owner),f.ownerFingerprint(foreign)],intent=await f.plan(identity,method,path,body,method==="POST"&&path.endsWith("/reconciliations")?"reconcile_account":null,method==="POST"&&path.endsWith("/reconciliations")?randomUUID():null);const wire=await f.send(actor,intent,csrf);ensure(wire.status===status,"ownership-denied-status");intent.outcome="rejected";await f.journal();ensure(f.ownerFingerprint(owner)===before[0]&&f.ownerFingerprint(foreign)===before[1],"both-owners-denied-unchanged");};
    const before=[f.ownerFingerprint(owner),f.ownerFingerprint(foreign)];ensure(await second.evaluate(async(path)=>(await fetch(path)).status,`/api/transactions/${id}`)===404,"foreign-get404");ensure(f.ownerFingerprint(owner)===before[0]&&f.ownerFingerprint(foreign)===before[1],"foreign-get-both-snapshots");
    await assertDenied(second,foreign,"PATCH",`/api/transactions/${id}/adjustment-reason`,{reason:`${f.marker} forbidden`,version},404);
    await assertDenied(second,foreign,"DELETE",`/api/transactions/${id}`,{version},404);
    await assertDenied(second,foreign,"POST",`/api/accounts/${cash.id}/reconciliations`,{actualBalanceMinor:"0",occurredAt:new Date().toISOString(),reason:`${f.marker} foreign`},422);
    await assertDenied(page,owner,"POST",`/api/accounts/${foreignAccount.id}/reconciliations`,{actualBalanceMinor:"0",occurredAt:new Date().toISOString(),reason:`${f.marker} foreign`},422);
    await assertDenied(page,owner,"POST",`/api/accounts/${cash.id}/reconciliations`,{actualBalanceMinor:"0",occurredAt:new Date().toISOString(),reason:`${f.marker} csrf`},403,false);
    await second.goto(`/transactions/${id}/edit`);await expect(second.getByRole("button",{name:"ตรวจผล / โหลดข้อมูลล่าสุด",exact:true})).toBeVisible();ensure(await second.getByLabel("เหตุผล",{exact:true}).count()===0,"foreign-ui-no-editor");
    f.checkpoint("live.ownership-csrf","https-api-db",{foreignGetPatchDelete:true,foreignAccountsBothDirections:true,csrfDenied:true,bothOwnerSnapshotsUnchanged:true});
    await page.goto(`/reconciliation?accountId=${cash.id}`);const lateAt=await fillReconciliation(page,"2.00",`${f.marker} late-session`);const late=await f.uiReconciliation(page,owner,cash,BigInt("200"),`${f.marker} late-session`,lateAt,true);await page.getByRole("button",{name:"บันทึกการกระทบยอด",exact:true}).click();await late.committed;await page.getByRole("button",{name:"ออกจากระบบ",exact:true}).click();await expect(page).toHaveURL(/\/login$/);await late.finish();await late.close();await f.auth(page,foreign,false);await page.goto("/reconciliation");await expect(page.getByLabel("ยอดเงินจริง (บาท)",{exact:true})).toHaveValue("");await expect(page.getByLabel("เหตุผล",{exact:true})).toHaveValue("");ensure(await page.getByText("กระทบยอดสำเร็จ",{exact:true}).count()===0,"late-session-result-not-revived");
    const anonymous=await browser.newContext({baseURL:origin,ignoreHTTPSErrors:true});try {const guest=await anonymous.newPage();await guest.goto("/login");const snapshot=[f.ownerFingerprint(owner),f.ownerFingerprint(foreign)];const intent=await f.plan(owner,"POST",`/api/accounts/${cash.id}/reconciliations`,{actualBalanceMinor:"0",occurredAt:new Date().toISOString(),reason:`${f.marker} no-session`},"reconcile_account",randomUUID());ensure((await f.send(guest,intent)).status===401,"session-required");intent.outcome="rejected";await f.journal();ensure(snapshot[0]===f.ownerFingerprint(owner)&&snapshot[1]===f.ownerFingerprint(foreign),"session-denial-both-unchanged");} finally {await anonymous.close();}
    f.checkpoint("ui.logout-session-late","controlled-delivery-loss",{actualCommitBeforeLogout:true,differentOwnerSession:true,oldDraftReceiptCleared:true,lateResponseIgnored:true,anonymous401:true});
    await page.getByRole("button",{name:"ออกจากระบบ",exact:true}).click();await expect(page).toHaveURL(/\/login$/);await f.auth(page,owner,false);await f.assertBalances(page,owner);
  } finally {await context.close();}
}

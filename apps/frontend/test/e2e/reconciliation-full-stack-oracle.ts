export type AccountExpectation = {
  id: string;
  owner: string;
  opening: bigint;
  trackingStart: bigint;
  version: number;
  firstUsed: "never" | "used";
};
type EntryBase = {
  id: string;
  owner: string;
  amount: bigint;
  at: bigint;
  reason: string | null;
  version: number;
  lifecycle: "active" | "deleted" | "purged";
};
type IncomeFields = { kind: "income"; destination: string; source: null; category: string };
type ExpenseFields = { kind: "expense"; source: string; destination: null; category: string };
type TransferFields = { kind: "transfer"; source: string; destination: string; category: null };
type AdjustmentFields = { kind: "adjustment"; category: null };
type DecreaseAccounts = { source: string; destination: null };
type IncreaseAccounts = { source: null; destination: string };
type IncomeEntry = EntryBase & IncomeFields;
type ExpenseEntry = EntryBase & ExpenseFields;
type TransferEntry = EntryBase & TransferFields;
type AdjustmentEntry = EntryBase & AdjustmentFields & (DecreaseAccounts | IncreaseAccounts);
export type ExpectedEntry = IncomeEntry | ExpenseEntry | TransferEntry | AdjustmentEntry;
type ExpectedAdjustmentReference = { id: string; version: 1 };
export type ExpectedReceipt = {
  accountId: string;
  occurredAt: bigint;
  calculated: bigint;
  actual: bigint;
  difference: bigint;
  adjustment: null | ExpectedAdjustmentReference;
};
export type ObservedRow = {
  id: string;
  owner: string;
  kind: string;
  amount: string;
  at: string;
  source: string | null;
  destination: string | null;
  category: string | null;
  reason: string | null;
  version: number;
  deleted: boolean;
  undoExpiresAt: string | null;
};
export type ObservedAccount = {
  id: string;
  owner: string;
  opening: string;
  trackingStart: string;
  version: number;
  firstUsed: boolean;
};
export type ObservedClaim = { owner: string; operation: string; key: string; resource: string | null; finalized: boolean };
export type ManifestOwner = { id: string; username: string; email: string };
export type FixtureManifest = {
  owner: ManifestOwner;
  accounts: string[];
  categories: string[];
  entries: string[];
  claims: ObservedClaim[];
};
export type CleanupObservation = {
  owner: ManifestOwner | null;
  accounts: string[];
  categories: string[];
  entries: string[];
  claims: ObservedClaim[];
};
type PurgeDeadline = { expiresAt: bigint };
export type PurgeRegistration = Pick<ExpectedEntry, "id" | "owner" | "version"> & PurgeDeadline;
export type ResourceOwner = { id: string; owner: string };
type FixtureLedgerObservation = { rows: ObservedRow[]; observedAt: string; accountOwners: ResourceOwner[]; categoryOwners: ResourceOwner[] };
export type FixtureObservation = CleanupObservation & FixtureLedgerObservation;
type WorkerPurgeScope = { action: "delete" | "absent"; eligible: string[] };
const minimum = -(BigInt("1") << BigInt("63")), maximum = (BigInt("1") << BigInt("63")) - BigInt("1");

export function instant(value: string): bigint {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!match) throw new Error("invalid exact instant");
  const [year, month, day, hour, minute, second] = match[1].split(/[-T:]/).map(Number);
  if (year < 1 || year > 9999) throw new Error("invalid instant year");
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, second, 0);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour || calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) throw new Error("invalid calendar instant");
  if (match[3] !== "Z" && (Number(match[3].slice(1, 3)) > 23 || Number(match[3].slice(4, 6)) > 59)) throw new Error("invalid instant offset");
  const milliseconds = Date.parse(`${match[1]}${match[3]}`);
  if (!Number.isFinite(milliseconds)) throw new Error("invalid exact instant");
  return BigInt(milliseconds) * BigInt("1000") + BigInt((match[2] ?? "").padEnd(6, "0").slice(0, 6));
}

export function isoInstant(value: bigint): string {
  let seconds = value / BigInt("1000000"), fraction = value % BigInt("1000000");
  if (fraction < BigInt("0")) { seconds--; fraction += BigInt("1000000"); }
  return new Date(Number(seconds * BigInt("1000"))).toISOString().replace(/\.\d{3}Z$/, `.${fraction.toString().padStart(6, "0")}Z`);
}

export function exactMoney(value: string): bigint {
  if (!/^-?(?:0|[1-9]\d*)$/.test(value)) throw new Error("invalid integer money");
  const parsed = BigInt(value);
  if (parsed < minimum || parsed > maximum) throw new Error("money outside int64");
  return parsed;
}

function effect(entry: ExpectedEntry, account: string): bigint {
  return (entry.destination === account ? entry.amount : BigInt("0")) - (entry.source === account ? entry.amount : BigInt("0"));
}

export function balanceAt(account: AccountExpectation, entries: readonly ExpectedEntry[], at: bigint): bigint {
  return entries.reduce((sum, entry) => sum + (entry.owner === account.owner && entry.lifecycle === "active" && entry.at >= account.trackingStart && entry.at <= at ? effect(entry, account.id) : BigInt("0")), account.opening);
}

export function balancesWithinRange(account: AccountExpectation, entries: readonly ExpectedEntry[]): boolean {
  const grouped = new Map<bigint, bigint>();
  for (const entry of entries) {
    if (entry.owner === account.owner && entry.lifecycle === "active" && entry.at >= account.trackingStart) grouped.set(entry.at, (grouped.get(entry.at) ?? BigInt("0")) + effect(entry, account.id));
  }
  let balance = account.opening;
  if (balance < minimum || balance > maximum) return false;
  for (const at of [...grouped.keys()].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)) {
    balance += grouped.get(at) ?? BigInt("0");
    if (balance < minimum || balance > maximum) return false;
  }
  return true;
}

export function planReconciliation(account: AccountExpectation, entries: readonly ExpectedEntry[], actual: bigint, at: bigint): ExpectedReceipt {
  const calculated = balanceAt(account, entries, at), difference = actual - calculated;
  if (actual < minimum || actual > maximum || difference < minimum || difference > maximum || difference > BigInt("99999999999999") || difference < BigInt("-99999999999999")) throw new Error("reconciliation outside accepted range");
  return { accountId: account.id, occurredAt: at, calculated, actual, difference, adjustment: null };
}

export function adjustmentFor(receipt: ExpectedReceipt, owner: string, id: string, reason: string): AdjustmentEntry {
  if (receipt.difference === BigInt("0")) throw new Error("no-op has no adjustment");
  const common = { id, owner, kind: "adjustment", category: null, amount: receipt.difference < BigInt("0") ? -receipt.difference : receipt.difference, at: receipt.occurredAt, reason, version: 1, lifecycle: "active" } satisfies EntryBase & AdjustmentFields;
  return receipt.difference < BigInt("0") ? { ...common, source: receipt.accountId, destination: null } : { ...common, source: null, destination: receipt.accountId };
}

function sameSet(expected: readonly string[], observed: readonly string[]): boolean {
  return expected.length === new Set(expected).size && observed.length === new Set(observed).size && JSON.stringify([...expected].sort()) === JSON.stringify([...observed].sort());
}

export function assertRows(expected: readonly ExpectedEntry[], observed: readonly ObservedRow[]): void {
  const retained = expected.filter((row) => row.lifecycle !== "purged");
  if (!sameSet(retained.map((row) => row.id), observed.map((row) => row.id))) throw new Error("row identity set mismatch");
  for (const row of retained) {
    const actual = observed.find((item) => item.id === row.id);
    if (!actual || actual.owner !== row.owner || actual.kind !== row.kind || exactMoney(actual.amount) !== row.amount || instant(actual.at) !== row.at || actual.source !== row.source || actual.destination !== row.destination || actual.category !== row.category || actual.reason !== row.reason || actual.version !== row.version || actual.deleted !== (row.lifecycle === "deleted")) throw new Error("row content mismatch");
  }
}

export function assertAccounts(expected: readonly AccountExpectation[], observed: readonly ObservedAccount[]): void {
  if (!sameSet(expected.map((row) => row.id), observed.map((row) => row.id))) throw new Error("account identity set mismatch");
  for (const row of expected) {
    const actual = observed.find((item) => item.id === row.id);
    if (!actual || actual.owner !== row.owner || exactMoney(actual.opening) !== row.opening || instant(`${actual.trackingStart}T00:00:00+07:00`) !== row.trackingStart || actual.version !== row.version || actual.firstUsed !== (row.firstUsed === "used")) throw new Error("account content mismatch");
  }
}

export function assertCleanupScope(manifest: FixtureManifest, observed: CleanupObservation): "delete" | "absent" {
  if (!observed.owner) {
    if (observed.accounts.length || observed.categories.length || observed.entries.length || observed.claims.length) throw new Error("absent owner has orphan resources");
    return "absent";
  }
  if (JSON.stringify(manifest.owner) !== JSON.stringify(observed.owner)) throw new Error("cleanup identity tuple mismatch");
  for (const resource of ["accounts", "categories", "entries"] as const) {
    if (!sameSet(manifest[resource], observed[resource])) throw new Error("cleanup resource manifest mismatch");
  }
  const claimKey = (claim: ObservedClaim) => JSON.stringify([claim.owner, claim.operation, claim.key, claim.resource, claim.finalized]);
  if (!sameSet(manifest.claims.map(claimKey), observed.claims.map(claimKey))) throw new Error("cleanup claim manifest mismatch");
  return "delete";
}

export function assertWorkerPurgeScope(manifest: FixtureManifest, expected: readonly ExpectedEntry[], registrations: readonly PurgeRegistration[], observed: FixtureObservation): WorkerPurgeScope {
  if (!sameSet(observed.accounts, observed.accountOwners.map((resource) => resource.id)) || !sameSet(observed.categories, observed.categoryOwners.map((resource) => resource.id))) throw new Error("cleanup resource owner binding mismatch");
  if ([...observed.accountOwners, ...observed.categoryOwners].some((resource) => resource.owner !== manifest.owner.id)) throw new Error("cleanup resource owner mismatch");
  const eligible: string[] = [];
  const registered = new Set<string>();
  for (const registration of registrations) {
    const row = expected.find((entry) => entry.id === registration.id);
    if (!row || registration.owner !== manifest.owner.id || row.owner !== registration.owner || row.version !== registration.version || row.lifecycle === "active" || registered.has(row.id)) throw new Error("purge registration tuple mismatch");
    const retained = observed.rows.find((entry) => entry.id === row.id);
    if (retained && (retained.undoExpiresAt === null || instant(retained.undoExpiresAt) !== registration.expiresAt)) throw new Error("purge registration expiry mismatch");
    registered.add(row.id);
    if (registration.expiresAt < instant(observed.observedAt)) eligible.push(row.id);
  }
  if (!observed.owner) {
    assertRows([], observed.rows);
    return { action: assertCleanupScope(manifest, observed), eligible };
  }
  const missing = eligible.filter((id) => !observed.entries.includes(id));
  const action = assertCleanupScope({ ...manifest, entries: manifest.entries.filter((id) => !missing.includes(id)) }, observed);
  assertRows(expected.map((row) => missing.includes(row.id) ? { ...row, lifecycle: "purged" } : row), observed.rows);
  return { action, eligible };
}

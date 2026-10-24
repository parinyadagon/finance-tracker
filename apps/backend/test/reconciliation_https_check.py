import argparse
import concurrent.futures
import datetime as dt
import hashlib
import http.client
import http.cookies
import json
from pathlib import Path
import secrets
import socket
import ssl
import subprocess
import uuid


ROOT = Path(__file__).resolve().parents[3]
ORIGIN = "https://preview.finance-tracker.localhost"
HOST = "preview.finance-tracker.localhost"


class LocalHTTPS(http.client.HTTPSConnection):
    def connect(self):
        self.sock = self._context.wrap_socket(
            socket.create_connection(("127.0.0.1", 443), self.timeout), server_hostname=HOST
        )


class Client:
    def __init__(self, ca):
        self.context = ssl.create_default_context(cafile=str(ca))
        self.cookies = {}
        self.csrf = ""
        self.count = 0

    def request(self, method, path, payload=None, status=200, key=None, origin=ORIGIN, csrf=True, discard_body=False):
        connection = LocalHTTPS(HOST, context=self.context, timeout=20)
        headers = {"Host": HOST, "Origin": origin, "Content-Type": "application/json"}
        if self.cookies:
            headers["Cookie"] = "; ".join(f"{key}={value}" for key, value in self.cookies.items())
        if csrf:
            headers["X-CSRF-Token"] = self.csrf
        if key:
            headers["Idempotency-Key"] = key
        data = json.dumps(payload, ensure_ascii=False).encode() if payload is not None else None
        connection.request(method, path, data, headers)
        response = connection.getresponse()
        raw = response.read() if not discard_body else b""
        self.count += 1
        for name, value in response.getheaders():
            if name.lower() == "set-cookie":
                cookie = http.cookies.SimpleCookie()
                cookie.load(value)
                for item in cookie.values():
                    if item.value:
                        self.cookies[item.key] = item.value
                    else:
                        self.cookies.pop(item.key, None)
        assert response.status == status, f"{method} {path.split('?')[0]} returned {response.status}, expected {status}"
        assert response.getheader("X-Request-ID"), "missing request ID"
        assert response.getheader("Cache-Control") == "no-store", "missing no-store"
        response.close()
        connection.close()
        if discard_body:
            return None
        result = json.loads(raw) if raw else None
        if path == "/api/auth/csrf":
            self.csrf = result["token"]
        return result


def sql(statement):
    command = ["docker", "compose", "--project-name", "finance-tracker-backend", "--file", str(ROOT / "infra/compose.yaml"),
               "--env-file", str(ROOT / "infra/.env.local"), "exec", "-T", "postgres-preview", "psql", "-U", "postgres", "-d", "finance_preview", "-v", "ON_ERROR_STOP=1", "-At"]
    result = subprocess.run(command, input=statement, text=True, capture_output=True, cwd=ROOT, timeout=30)
    if result.returncode:
        raise RuntimeError("guarded Preview fixture SQL failed")
    return result.stdout.strip()


def guarded_user(username):
    assert username.startswith("par233_") and username[7:].isalnum()
    email = username + "@example.com"
    owner = sql(f"SELECT id::text FROM users WHERE username='{username}' AND email='{email}';")
    uuid.UUID(owner)
    return owner


def cleanup(username):
    owner = guarded_user(username)
    guard = f"id='{owner}' AND username='{username}' AND email='{username}@example.com'"
    sql(f"""BEGIN;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM users WHERE {guard}) THEN RAISE EXCEPTION 'fixture ownership guard'; END IF; END $$;
DELETE FROM idempotency_records WHERE user_id='{owner}';
DELETE FROM transactions WHERE user_id='{owner}';
DELETE FROM accounts WHERE user_id='{owner}';
DELETE FROM categories WHERE user_id='{owner}';
DELETE FROM sessions WHERE user_id='{owner}';
DELETE FROM security_events WHERE user_id='{owner}';
DELETE FROM users WHERE {guard};
COMMIT;""")
    assert sql(f"SELECT count(*) FROM users WHERE id='{owner}';") == "0"


def run(ca, clone_auth_fixture):
    usernames = []
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    dirty = subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip()
    manifest = (ROOT / "apps/frontend/lib/api/generated/contracts-manifest.json").read_bytes()
    report = {"origin": ORIGIN, "sourceCommit": commit, "sourceTreeClean": not dirty,
              "contractsManifestSha256": hashlib.sha256(manifest).hexdigest(),
              "checks": [], "syntheticUsersRemoved": False}
    clients = []
    def passed(name):
        report["checks"].append({"name": name, "status": "passed"})
    try:
        fixture_password = "P233!" + secrets.token_hex(16)
        for index in range(2):
            client = Client(ca)
            client.request("GET", "/api/auth/csrf")
            username = "par233_" + secrets.token_hex(6)
            password = fixture_password if clone_auth_fixture else "P233!" + secrets.token_hex(16)
            if clone_auth_fixture and index == 1:
                source = usernames[0]
                source_id = guarded_user(source)
                copied = sql(f"INSERT INTO users(username,email,email_normalized,password_hash) SELECT '{username}','{username}@example.com','{username}@example.com',password_hash FROM users WHERE id='{source_id}' AND username='{source}' AND email='{source}@example.com' RETURNING id::text;")
                uuid.UUID(copied.splitlines()[0])
            else:
                client.request("POST", "/api/auth/sign-up", {"username": username, "email": username + "@example.com", "password": password}, 201)
            usernames.append(username)
            guarded_user(username)
            client.request("POST", "/api/auth/logout", {}, 204)
            client.request("GET", "/api/auth/csrf")
            client.request("POST", "/api/auth/login", {"identifier": username, "password": password})
            clients.append(client)
        client, foreign = clients
        report["authFixture"] = "one real signup and one guarded hash-copy identity" if clone_auth_fixture else "two real signups"
        passed("real HTTPS signup logout login session and CSRF with " + report["authFixture"])
        now = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=1)).replace(microsecond=123456)
        instant = now.isoformat().replace("+00:00", "Z")
        tracking = (now - dt.timedelta(days=1)).date().isoformat()
        account = client.request("POST", "/api/onboarding/complete", {"name": "PAR233 synthetic cash", "type": "cash", "openingBalanceMinor": "1000000", "trackingStartDate": tracking}, 201)
        account_id = account["id"]
        second = client.request("POST", "/api/accounts", {"name": "PAR233 synthetic bank", "type": "bank", "openingBalanceMinor": "2000000", "trackingStartDate": tracking}, 201)
        income_category = client.request("GET", "/api/categories/income")[0]["id"]
        expense_category = client.request("GET", "/api/categories/expense")[0]["id"]
        expected = {account_id: 1000000, second["id"]: 2000000}
        def balances():
            actual = {row["id"]: int(row["balanceMinor"]) for row in client.request("GET", "/api/accounts")}
            assert actual == expected, "independent money oracle mismatch"
        path = f"/api/accounts/{account_id}/reconciliations"
        body = {"actualBalanceMinor": "980000", "occurredAt": instant, "reason": "ตรวจนับ synthetic"}
        key = "par233-" + str(uuid.uuid4())
        client.request("POST", path, body, 201, key, discard_body=True)
        created = client.request("POST", path, body, 201, key)
        assert created["status"] == "created" and created["calculatedBalanceMinor"] == "1000000" and created["differenceMinor"] == "-20000"
        expected[account_id] -= 20000
        balances()
        assert client.request("POST", path, body, 201, key) == created
        owner = guarded_user(usernames[0])
        assert sql(f"SELECT count(*) FROM transactions WHERE user_id='{owner}' AND type='adjustment';") == "1", "discarded response created duplicate rows"
        passed("negative adjustment committed with discarded response body and same-key recovery")
        positive = {**body, "actualBalanceMinor": "1020000"}
        result = client.request("POST", path, positive, 201, "par233-" + str(uuid.uuid4()))
        assert result["differenceMinor"] == "40000" and result["adjustment"]["version"] == 1
        expected[account_id] += 40000
        balances()
        passed("positive adjustment independent money oracle")
        noop_body = {**body, "actualBalanceMinor": "1020000"}
        noop_key = "par233-" + str(uuid.uuid4())
        noop = client.request("POST", path, noop_body, key=noop_key)
        assert noop["status"] == "no-op" and noop["adjustment"] is None and noop["differenceMinor"] == "0"
        income = client.request("POST", "/api/transactions/income", {"destinationAccountId": account_id, "categoryId": income_category, "amountMinor": "123", "occurredAt": instant}, 201, "par233-" + str(uuid.uuid4()))
        expected[account_id] += 123
        balances()
        assert client.request("POST", path, noop_body, key=noop_key) == noop
        passed("no-op replay after ledger mutation")
        detail_path = "/api/transactions/" + created["adjustment"]["id"]
        before = client.request("GET", detail_path)
        after = client.request("PATCH", detail_path + "/adjustment-reason", {"reason": "แก้เหตุผล", "version": 1})
        assert after["version"] == 2 and after["note"] == "แก้เหตุผล"
        assert {key: value for key, value in before.items() if key not in ("note", "version")} == {key: value for key, value in after.items() if key not in ("note", "version")}
        conflict = client.request("PATCH", detail_path + "/adjustment-reason", {"reason": "stale", "version": 1}, 409)
        assert conflict["currentVersion"] == 2 and conflict["currentTransaction"] == after
        assert client.request("POST", path, body, 201, key) == created
        balances()
        passed("reason-only edit immutable fields stale-version conflict and original replay")
        deleted = client.request("DELETE", detail_path, {"version": 2})
        expected[account_id] += 20000
        balances()
        assert client.request("POST", path, body, 201, key) == created
        restored = client.request("POST", "/api/transactions/undo", {"undoToken": deleted["undoToken"]})
        expected[account_id] -= 20000
        assert restored["version"] == 4 and restored["id"] == before["id"]
        balances()
        passed("negative adjustment Delete Undo and replay")
        positive_path = "/api/transactions/" + result["adjustment"]["id"]
        token = client.request("DELETE", positive_path, {"version": 1})
        expected[account_id] -= 40000
        balances()
        client.request("POST", "/api/transactions/undo", {"undoToken": token["undoToken"]})
        expected[account_id] += 40000
        balances()
        passed("positive adjustment Delete Undo")
        client.request("POST", path, {**body, "reason": "different"}, 409, key)
        foreign.request("POST", path, body, 422, "par233-" + str(uuid.uuid4()))
        foreign.request("PATCH", detail_path + "/adjustment-reason", {"reason": "foreign", "version": 4}, 404)
        client.request("POST", path, {**body, "actualBalanceMinor": "+1"}, 422, "par233-" + str(uuid.uuid4()))
        client.request("POST", path, {**body, "userId": "forbidden"}, 400, "par233-" + str(uuid.uuid4()))
        client.request("POST", path, body, 403, "par233-" + str(uuid.uuid4()), origin="https://evil.invalid")
        client.request("POST", path, body, 403, "par233-" + str(uuid.uuid4()), csrf=False)
        passed("ownership strict JSON money syntax Origin and CSRF")
        concurrent_body = {**body, "actualBalanceMinor": "1030000"}
        concurrent_key = "par233-" + str(uuid.uuid4())
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(lambda _: client.request("POST", path, concurrent_body, 201, concurrent_key), range(2)))
        assert outcomes[0] == outcomes[1]
        expected[account_id] = 1030000
        balances()
        passed("actual concurrent same-key created response")
        client.request("POST", "/api/transactions/expense", {"sourceAccountId": account_id, "categoryId": expense_category, "amountMinor": "111", "occurredAt": instant}, 201, "par233-" + str(uuid.uuid4()))
        expected[account_id] -= 111
        transfer = client.request("POST", "/api/transactions/transfer", {"sourceAccountId": account_id, "destinationAccountId": second["id"], "amountMinor": "222", "occurredAt": instant}, 201, "par233-" + str(uuid.uuid4()))
        expected[account_id] -= 222
        expected[second["id"]] += 222
        balances()
        edited = client.request("PATCH", "/api/transactions/" + income["id"], {"type": "income", "destinationAccountId": account_id, "categoryId": income_category, "amountMinor": "124", "occurredAt": instant, "version": 1})
        assert edited["version"] == 2
        expected[account_id] += 1
        balances()
        assert client.request("GET", "/api/transactions/" + transfer["id"])["type"] == "transfer"
        assert client.request("GET", "/api/transactions?type=adjustment")["total"] == "3"
        passed("legacy Income Expense Transfer Edit and adjustment filter regressions")
        report["httpsRequests"] = sum(item.count for item in clients)
        report["status"] = "passed"
        return report
    finally:
        for username in usernames:
            cleanup(username)
        report["syntheticUsersRemoved"] = True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ca", type=Path, default=ROOT / "infra/.state/caddy-root.crt")
    parser.add_argument("--report", type=Path, default=ROOT / ".audit/par233-owner/https-oracle.json")
    parser.add_argument("--clone-auth-fixture", action="store_true", help="Use one real signup and clone its hash only into a guarded synthetic foreign identity; do not reset rate limits")
    args = parser.parse_args()
    assert args.report.resolve().is_relative_to((ROOT / ".audit").resolve()), "reports must stay ignored"
    try:
        report = run(args.ca, args.clone_auth_fixture)
    except Exception as error:
        report = {"status": "failed", "errorType": type(error).__name__, "message": str(error) if isinstance(error, AssertionError) else "driver failed; inspect local runtime", "syntheticUsersRemoved": "cleanup attempted"}
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        raise SystemExit(1)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"PASS {len(report['checks'])} scenarios, {report['httpsRequests']} HTTPS requests, guarded cleanup complete")


if __name__ == "__main__":
    main()

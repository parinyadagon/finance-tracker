import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import secrets
import subprocess
import sys
import traceback
import uuid

sys.dont_write_bytecode = True

from reconciliation_https_check import Client, ORIGIN, ROOT, sql


def compose(*arguments):
    command = ["docker", "compose", "--project-name", "finance-tracker-backend",
               "--file", str(ROOT / "infra/compose.yaml"), "--env-file", str(ROOT / "infra/.env.local"), *arguments]
    return subprocess.check_output(command, cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()


def target_receipt():
    ids = compose("ps", "-q", "api-preview", "postgres-preview").splitlines()
    assert len(ids) == 2, "owned Preview API and database must be running"
    receipts = []
    for container_id in ids:
        raw = subprocess.check_output(["docker", "inspect", "--format",
                                       "{{json .Config.Labels}}", container_id], cwd=ROOT, text=True)
        labels = json.loads(raw)
        owner = Path(labels["com.docker.compose.project.working_dir"])
        assert owner.resolve() == (ROOT / "infra").resolve(), "Preview belongs to a different checkout"
        service = labels["com.docker.compose.service"]
        assert service in {"api-preview", "postgres-preview"}
        image = subprocess.check_output(["docker", "inspect", "--format", "{{.Image}}", container_id], cwd=ROOT, text=True).strip()
        receipts.append({"service": service, "containerId": container_id, "imageId": image})
    return receipts


def source_receipt():
    paths = set()
    for subtree in ["apps/backend/internal", "apps/backend/cmd", "apps/backend/migrations", "apps/backend/test", "apps/frontend/lib/api/generated"]:
        paths.update(path for path in (ROOT / subtree).rglob("*") if path.is_file() and "__pycache__" not in path.parts)
    paths.update([ROOT / "infra/compose.yaml", ROOT / "infra/app.sh", ROOT / "apps/backend/go.mod", ROOT / "apps/backend/tygo.yaml"])
    digest = hashlib.sha256()
    for path in sorted(paths):
        digest.update(path.relative_to(ROOT).as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    return {"sourceCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
            "sourceTreeClean": not bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip()),
            "sourceInputSha256": digest.hexdigest(), "sourceInputFiles": len(paths),
            "contractsManifestSha256": hashlib.sha256((ROOT / "apps/frontend/lib/api/generated/contracts-manifest.json").read_bytes()).hexdigest()}


class ReceiptClient(Client):
    def __init__(self, ca, receipts, actor):
        super().__init__(ca)
        self.receipts, self.actor = receipts, actor

    def request(self, method, path, payload=None, status=200, **options):
        result = super().request(method, path, payload, status, **options)
        receipt = {"actor": self.actor, "method": method, "path": path, "status": status}
        if isinstance(result, dict):
            for field in ["asOf", "currentVersion", "reason", "code"]:
                if field in result:
                    receipt[field] = result[field]
            for field in ["account", "currentAccount"]:
                if field in result:
                    receipt[field] = {key: result[field][key] for key in ["id", "version", "archived", "balanceMinor"]}
        self.receipts.append(receipt)
        return result


def guarded_user(username):
    assert username.startswith("par236_") and len(username) == 19 and username[7:].isalnum()
    owner = sql(f"SELECT id::text FROM users WHERE username='{username}' AND email='{username}@example.com';")
    uuid.UUID(owner)
    return owner


def cleanup(username):
    target_receipt()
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


def run(ca, clone_auth_fixture, report):
    report.update(source_receipt())
    report["target"] = target_receipt()
    report["origin"] = ORIGIN
    report["checks"], report["receipts"] = [], []
    users, clients = [], []
    def passed(name):
        report["checks"].append({"name": name, "status": "passed"})
    try:
        password = "P236!" + secrets.token_hex(16)
        for index in range(2):
            client = ReceiptClient(ca, report["receipts"], "owner" if index == 0 else "foreign")
            clients.append(client)
            client.request("GET", "/api/auth/csrf")
            username = "par236_" + secrets.token_hex(6)
            if clone_auth_fixture and index == 1:
                source = guarded_user(users[0])
                inserted = sql(f"INSERT INTO users(username,email,email_normalized,password_hash) SELECT '{username}','{username}@example.com','{username}@example.com',password_hash FROM users WHERE id='{source}' AND username='{users[0]}' RETURNING id::text;")
                uuid.UUID(inserted.splitlines()[0])
            else:
                client.request("POST", "/api/auth/sign-up", {"username": username, "email": username + "@example.com", "password": password}, 201)
            users.append(username)
            guarded_user(username)
            client.request("POST", "/api/auth/logout", {}, 204)
            client.request("GET", "/api/auth/csrf")
            client.request("POST", "/api/auth/login", {"identifier": username, "password": password})
        client, foreign = clients
        report["authFixture"] = "one signup plus one guarded synthetic hash copy" if clone_auth_fixture else "two signups"
        passed("verified HTTPS genuine auth sessions and CSRF")
        now = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=1)
        instant, tracking = now.isoformat().replace("+00:00", "Z"), (now - dt.timedelta(days=1)).date().isoformat()
        first = client.request("POST", "/api/onboarding/complete", {"name": "Cash", "type": "cash", "openingBalanceMinor": "1000", "trackingStartDate": tracking}, 201)
        second = client.request("POST", "/api/accounts", {"name": "Bank", "type": "bank", "openingBalanceMinor": "200", "trackingStartDate": tracking}, 201)
        a, b = first["id"], second["id"]
        path = "/api/accounts/" + a
        income_category = client.request("GET", "/api/categories/income")[0]["id"]
        expense_category = client.request("GET", "/api/categories/expense")[0]["id"]
        key = lambda: "par236-" + str(uuid.uuid4())
        def balances(expected_a, expected_b, archived=False):
            snapshot = client.request("GET", "/api/accounts/management")
            assert snapshot["asOf"] and len(snapshot["accounts"]) == 2
            rows = {row["id"]: row for row in snapshot["accounts"]}
            assert {identity: int(row["balanceMinor"]) for identity, row in rows.items()} == {a: expected_a, b: expected_b}, "literal money oracle"
            assert rows[a]["archived"] is archived and rows[b]["archived"] is False
            report["checks"].append({"name": "management literal balances", "status": "passed", "asOf": snapshot["asOf"], "a": expected_a, "b": expected_b, "total": expected_a + expected_b, "archivedA": archived})
            return rows
        balances(1000, 200)
        income = client.request("POST", "/api/transactions/income", {"destinationAccountId": a, "categoryId": income_category, "amountMinor": "500", "occurredAt": instant}, 201, key=key())
        expense = client.request("POST", "/api/transactions/expense", {"sourceAccountId": a, "categoryId": expense_category, "amountMinor": "125", "occurredAt": instant}, 201, key=key())
        transfer = client.request("POST", "/api/transactions/transfer", {"sourceAccountId": a, "destinationAccountId": b, "amountMinor": "250", "occurredAt": instant}, 201, key=key())
        balances(1125, 450)
        changed = client.request("POST", path + "/archive", {"version": 1, "acknowledgedBalanceMinor": "1000"}, 409)
        assert changed["reason"] == "balance_changed" and changed["currentVersion"] == 1 and changed["currentAccount"]["balanceMinor"] == "1125"
        adjustment = client.request("POST", path + "/reconciliations", {"actualBalanceMinor": "1000", "occurredAt": instant, "reason": "synthetic count"}, 201, key=key())["adjustment"]
        balances(1000, 450)
        before = {row["id"]: client.request("GET", "/api/transactions/" + row["id"]) for row in [income, expense, transfer, adjustment]}
        client.request("POST", path + "/archive", {"version": 1, "acknowledgedBalanceMinor": "1000"}, discard_body=True)
        latest = balances(1000, 450, True)[a]
        assert latest["version"] == 2 and latest["hasBeenUsed"]
        stale = client.request("POST", path + "/archive", {"version": 1, "acknowledgedBalanceMinor": "0"}, 409)
        assert stale["reason"] == "version_changed" and stale["currentVersion"] == 2
        assert client.request("POST", path + "/archive", {"version": 2, "acknowledgedBalanceMinor": "0"})["account"] == latest
        for identity, original in before.items():
            current = client.request("GET", "/api/transactions/" + identity)
            expected = dict(original)
            expected["sourceAccountArchived"] = original["sourceAccountId"] == a
            expected["destinationAccountArchived"] = original["destinationAccountId"] == a
            assert current == expected, "archive preserves ledger details and updates reference markers"
        active = client.request("GET", "/api/accounts")
        assert len(active) == 1 and active[0]["id"] == b and len(active[0]) == 8
        assert client.request("GET", "/api/transactions/form-preferences?type=income")["lastAccountId"] is None
        passed("archive exact confirmation lost-body latest-read stale intent no-op preserved history and active-only readers")
        client.request("PATCH", path, {"version": 2, "name": "Cash", "type": "cash", "openingBalanceMinor": "1000", "trackingStartDate": tracking}, 404)
        client.request("POST", "/api/transactions/income", {"destinationAccountId": a, "categoryId": income_category, "amountMinor": "1", "occurredAt": instant}, 422, key=key())
        foreign.request("POST", path + "/archive", {"version": 2, "acknowledgedBalanceMinor": "1000"}, 404)
        foreign.request("DELETE", path, {"version": 2}, 404)
        assert foreign.request("GET", "/api/accounts/management")["accounts"] == []
        client.request("POST", path + "/archive", {"version": 2}, 422)
        client.request("POST", path + "/archive", {"version": 2, "acknowledgedBalanceMinor": "0", "ownerId": "forbidden"}, 400)
        client.request("POST", path + "/archive", {"version": 2, "acknowledgedBalanceMinor": "0"}, 403, csrf=False)
        client.request("POST", path + "/unarchive", {"version": 2}, 403, origin="https://evil.invalid")
        passed("ownership strict JSON acknowledgment and CSRF origin guards")
        edited = client.request("PATCH", "/api/transactions/" + expense["id"], {"version": 1, "type": "expense", "sourceAccountId": a, "categoryId": expense_category, "amountMinor": "175", "occurredAt": instant})
        assert edited["version"] == 2
        reason = client.request("PATCH", "/api/transactions/" + adjustment["id"] + "/adjustment-reason", {"version": 1, "reason": "synthetic updated reason"})
        assert reason["version"] == 2
        balances(950, 450, True)
        for row, version, without_a, without_b in [(income, 1, 450, 450), (expense, 2, 1125, 450), (transfer, 1, 1200, 200), (adjustment, 2, 1075, 450)]:
            deleted = client.request("DELETE", "/api/transactions/" + row["id"], {"version": version})
            balances(without_a, without_b, True)
            restored = client.request("POST", "/api/transactions/undo", {"undoToken": deleted["undoToken"]})
            assert restored["id"] == row["id"] and restored["version"] == version + 2
            balances(950, 450, True)
        client.request("DELETE", path, {"version": 2}, 422)
        passed("archived Expense edit Adjustment reason and all four Delete Undo preserve literal balances")
        reused = client.request("POST", "/api/accounts", {"name": " CASH ", "type": "cash", "openingBalanceMinor": "0", "trackingStartDate": tracking}, 201)
        collision = client.request("POST", path + "/unarchive", {"version": 2}, 422)
        assert collision["fieldErrors"]["name"] == ["duplicate"]
        client.request("PATCH", path + "/archived-metadata", {"version": 2, "name": "Recovered", "type": "e_wallet", "openingBalanceMinor": "0"}, 400)
        renamed = client.request("PATCH", path + "/archived-metadata", {"version": 2, "name": " Recovered ", "type": "e_wallet"})["account"]
        assert renamed["version"] == 3 and renamed["openingBalanceMinor"] == "1000" and renamed["trackingStartDate"] == tracking and renamed["hasBeenUsed"]
        client.request("DELETE", "/api/accounts/" + reused["id"], {"version": 1}, 204)
        client.request("DELETE", "/api/accounts/" + reused["id"], {"version": 1}, 404)
        unarchived = client.request("POST", path + "/unarchive", {"version": 3})["account"]
        assert not unarchived["archived"] and unarchived["version"] == 4
        assert client.request("POST", path + "/unarchive", {"version": 4})["account"] == unarchived
        balances(950, 450)
        client.request("PATCH", path, {"version": 4, "name": "Recovered", "type": "e_wallet", "openingBalanceMinor": "0", "trackingStartDate": tracking}, 422)
        client.request("DELETE", "/api/accounts/" + b, {"version": 1}, 422)
        client.request("POST", "/api/accounts/" + b + "/archive", {"version": 1, "acknowledgedBalanceMinor": "450"})
        client.request("POST", path + "/archive", {"version": 4, "acknowledgedBalanceMinor": "950"}, 422)
        client.request("DELETE", path, {"version": 4}, 422)
        passed("normalized collision archived metadata recovery permanent usage eligible delete and last-active guards")
        report["status"] = "passed"
    finally:
        report["httpsRequests"] = sum(client.count for client in clients)
        cleaned = []
        for username in users:
            cleanup(username)
            cleaned.append(username)
        report["syntheticUsersRemoved"] = len(cleaned) == len(users)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ca", type=Path, default=ROOT / "infra/.state/caddy-root.crt")
    parser.add_argument("--report", type=Path, default=ROOT / ".audit/ft18a-https.json")
    parser.add_argument("--clone-auth-fixture", action="store_true", help="One real signup and a hash copy into a unique synthetic foreign identity; preserve rate-limit counters")
    args = parser.parse_args()
    assert args.report.resolve().is_relative_to((ROOT / ".audit").resolve()), "report must stay ignored"
    report = {"status": "failed", "syntheticUsersRemoved": False}
    try:
        run(args.ca, args.clone_auth_fixture, report)
    except Exception as error:
        report["status"] = "failed"
        report["errorType"] = type(error).__name__
        report["message"] = str(error) if isinstance(error, AssertionError) else "driver failed; inspect local runtime"
        frame = traceback.extract_tb(error.__traceback__)[-1]
        report["failureLocation"] = {"file": Path(frame.filename).name, "line": frame.lineno, "function": frame.name}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if report["status"] != "passed":
        raise SystemExit(1)
    print(f"PASS {len(report['checks'])} checks, {report['httpsRequests']} verified HTTPS requests, guarded cleanup complete")


if __name__ == "__main__":
    main()

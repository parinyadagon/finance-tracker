import argparse
import datetime as dt
import json
from pathlib import Path
import secrets
import sys
import traceback
import uuid

sys.dont_write_bytecode = True
from reconciliation_https_check import Client, ORIGIN, ROOT, sql
from account_lifecycle_https_check import source_receipt, target_receipt


class CategoryClient(Client):
    def __init__(self, ca, receipts, actor):
        super().__init__(ca)
        self.receipts, self.actor = receipts, actor

    def request(self, method, path, payload=None, status=200, **options):
        result = super().request(method, path, payload, status, **options)
        receipt = {"actor": self.actor, "method": method, "path": path, "status": status}
        if options.get("discard_body"):
            receipt["responseBodyDiscarded"] = True
        if isinstance(result, dict):
            for field in ["code", "currentVersion", "category", "currentCategory"]:
                if field in result:
                    receipt[field] = result[field]
        self.receipts.append(receipt)
        return result


def guarded_user(username):
    assert username.startswith("par239_") and len(username) == 19 and username[7:].isalnum()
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
    report.update(target=target_receipt(), origin=ORIGIN, checks=[], receipts=[])
    users, clients = [], []
    def passed(name):
        report["checks"].append({"name": name, "status": "passed"})
    try:
        password = "P239!" + secrets.token_hex(16)
        for index in range(2):
            client = CategoryClient(ca, report["receipts"], "owner" if index == 0 else "foreign")
            clients.append(client)
            client.request("GET", "/api/auth/csrf")
            username = "par239_" + secrets.token_hex(6)
            if clone_auth_fixture and index == 1:
                source = guarded_user(users[0])
                owner = sql(f"INSERT INTO users(username,email,email_normalized,password_hash) SELECT '{username}','{username}@example.com','{username}@example.com',password_hash FROM users WHERE id='{source}' AND username='{users[0]}' RETURNING id::text;")
                uuid.UUID(owner.splitlines()[0])
            else:
                client.request("POST", "/api/auth/sign-up", {"username": username, "email": username + "@example.com", "password": password}, 201)
            users.append(username)
            guarded_user(username)
            client.request("POST", "/api/auth/logout", {}, 204)
            client.request("GET", "/api/auth/csrf")
            client.request("POST", "/api/auth/login", {"identifier": username, "password": password})
        report["authFixture"] = "one signup plus guarded synthetic hash copy" if clone_auth_fixture else "two signups"
        owner, foreign = clients
        identity = guarded_user(users[0])
        anonymous = CategoryClient(ca, report["receipts"], "anonymous")
        clients.append(anonymous)
        anonymous.request("GET", "/api/categories/management", status=401)
        passed("genuine auth sessions verified TLS and unauthenticated management refusal")
        now = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=1)
        instant = now.isoformat().replace("+00:00", "Z")
        unprepared = owner.request("POST", "/api/categories", {"type": "income", "name": "อื่น ๆ", "color": "#16A34A", "icon": "gift"}, 409)
        assert unprepared["code"] == "ONBOARDING_REQUIRED"
        assert sql(f"SELECT count(*) FROM categories WHERE user_id='{identity}';") == "0"
        owner.request("POST", "/api/onboarding/prepare", status=204)
        early = owner.request("POST", "/api/categories", {"type": "income", "name": "Before first account", "color": "#16A34A", "icon": "gift"}, 201)["category"]
        assert sql(f"SELECT count(*) FROM accounts WHERE user_id='{identity}';") == "0"
        owner.request("DELETE", "/api/categories/"+early["id"], {"version": 1}, 204)
        onboarding_categories = owner.request("GET", "/api/categories/management")["categories"]
        deleted_seed = next(c for c in onboarding_categories if c["type"] == "income" and not c["systemDefault"])
        renamed_seed = next(c for c in onboarding_categories if c["type"] == "expense" and not c["systemDefault"])
        owner.request("DELETE", "/api/categories/"+deleted_seed["id"], {"version": 1}, 204)
        customized = owner.request("PATCH", "/api/categories/"+renamed_seed["id"], {"version": 1, "name": "Onboarding dining", "color": "#2563EB", "icon": "house"})["category"]
        owner.request("POST", "/api/onboarding/prepare", status=204)
        assert owner.request("GET", "/api/categories/"+renamed_seed["id"])["category"] == customized
        owner.request("GET", "/api/categories/"+deleted_seed["id"], status=404)
        assert sql(f"SELECT count(*) FROM categories WHERE user_id='{identity}';") == "17"
        passed("fresh owner cannot hijack system Other; preparation permits pre-account customization and retry preserves it")
        account = owner.request("POST", "/api/onboarding/complete", {"name": "Proof cash", "type": "cash", "openingBalanceMinor": "1000", "trackingStartDate": (now-dt.timedelta(days=1)).date().isoformat()}, 201)["id"]
        metadata = {"name": "Category", "color": "#16A34A", "icon": "gift"}
        def create(kind, name):
            return owner.request("POST", "/api/categories", {"type": kind, **metadata, "name": name}, 201)["category"]
        def detail(c):
            return owner.request("GET", "/api/categories/"+c["id"])["category"]
        def financial_snapshot():
            return sql(f"SELECT jsonb_build_object('accounts',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM accounts a WHERE user_id='{identity}'),'transactions',(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM transactions t WHERE user_id='{identity}'),'claims',(SELECT jsonb_agg(to_jsonb(i) ORDER BY operation,idempotency_key) FROM idempotency_records i WHERE user_id='{identity}'))::text;")
        def financial_oracle(kind, transaction_id, category_id, expected_balance):
            matches = sql(f"SELECT count(*)=1 AND bool_and(user_id='{identity}' AND type='{kind}' AND amount_minor=100 AND category_id='{category_id}' AND version=1 AND note IS NULL AND occurred_at='{instant}'::timestamptz AND deleted_at IS NULL AND undo_expires_at IS NULL AND undo_token_hash IS NULL AND ((type='income' AND source_account_id IS NULL AND destination_account_id='{account}') OR (type='expense' AND destination_account_id IS NULL AND source_account_id='{account}'))) FROM transactions WHERE id='{transaction_id}';")
            assert matches == "t", "literal persisted transaction payload/version/owner/reference oracle"
            assert sql(f"SELECT count(*)=1 AND bool_and(version=1 AND opening_balance_minor=1000 AND first_used_at IS NOT NULL) FROM accounts WHERE user_id='{identity}' AND id='{account}';") == "t"
            balance = sql(f"SELECT (a.opening_balance_minor::numeric+COALESCE(SUM(CASE WHEN t.destination_account_id=a.id THEN t.amount_minor::numeric ELSE -t.amount_minor::numeric END),0))::bigint FROM accounts a LEFT JOIN transactions t ON t.user_id=a.user_id AND (t.source_account_id=a.id OR t.destination_account_id=a.id) AND t.deleted_at IS NULL AND (t.occurred_at AT TIME ZONE 'Asia/Bangkok')::date>=a.tracking_start_date WHERE a.user_id='{identity}' AND a.id='{account}' GROUP BY a.id;")
            assert int(balance) == expected_balance, "literal persisted derived balance oracle"
            report["checks"].append({"name": kind+" persisted financial oracle", "status": "passed", "transactionVersion": 1, "amountMinor": "100", "openingBalanceMinor": "1000", "derivedBalanceMinor": str(expected_balance)})

        management = owner.request("GET", "/api/categories/management")["categories"]
        assert len(management) == 17 and sum(c["systemDefault"] for c in management) == 2
        assert owner.request("GET", "/api/categories/"+renamed_seed["id"])["category"] == customized
        owner.request("GET", "/api/categories/"+deleted_seed["id"], status=404)
        assert all(c["name"] != renamed_seed["name"] for c in management if c["type"] == "expense")
        passed("first-account completion preserves deleted and renamed ordinary defaults")
        for system in [c for c in management if c["systemDefault"]]:
            path = "/api/categories/"+system["id"]
            edited = owner.request("PATCH", path, {"version": 1, **metadata, "name": system["name"]})["category"]
            assert edited["version"] == 2
            owner.request("PATCH", path, {"version": 2, **metadata}, 422)
            owner.request("POST", path+"/archive", {"version": 2}, 422)
            owner.request("DELETE", path, {"version": 2}, 422)
        owner.request("POST", "/api/onboarding/prepare", status=204)
        assert all(c["color"] == "#16A34A" and c["version"] == 2 for c in owner.request("GET", "/api/categories/management")["categories"] if c["systemDefault"])
        passed("both system Other protection appearance customization and preparation retry preservation")
        ordinary = next(c for c in management if not c["systemDefault"] and c["version"] == 1)
        owner.request("DELETE", "/api/categories/"+ordinary["id"], {"version": 1}, 204)
        custom = create("income", "Lifecycle does not reseed")
        owner.request("GET", "/api/categories/"+ordinary["id"], status=404)
        owner.request("DELETE", "/api/categories/"+custom["id"], {"version": 1}, 204)
        passed("lifecycle Create does not resurrect intentionally deleted ordinary default")
        for kind in ["income", "expense"]:
            c = create(kind, " Cafe\u0301 ")
            assert c["name"] == "Café" and c["version"] == 1 and not c["hasBeenUsed"]
            path = "/api/categories/"+c["id"]
            owner.request("POST", "/api/categories", {"type": kind, **metadata, "name": " CAFÉ "}, 422)
            owner.request("POST", path+"/archive", {"version": 1}, discard_body=True)
            latest = detail(c)
            assert latest["archived"] and latest["version"] == 2
            assert sql(f"SELECT archived_at IS NOT NULL AND version=2 FROM categories WHERE user_id='{identity}' AND id='{c['id']}';") == "t"
            for method, suffix, payload in [("PATCH", "", {"version": 1, **metadata}), ("POST", "/archive", {"version": 1}), ("POST", "/unarchive", {"version": 1}), ("DELETE", "", {"version": 1})]:
                conflict = owner.request(method, path+suffix, payload, 409)
                assert conflict["currentVersion"] == 2 and conflict["currentCategory"] == latest
            assert owner.request("POST", path+"/archive", {"version": 2})["category"] == latest
            replacement = create(kind, "CAFÉ")
            owner.request("POST", path+"/unarchive", {"version": 2}, 422)
            renamed = owner.request("PATCH", path, {"version": 2, **metadata, "name": "Recovered "+kind})["category"]
            assert renamed["archived"] and renamed["version"] == 3
            active = owner.request("POST", path+"/unarchive", {"version": 3})["category"]
            assert not active["archived"] and active["version"] == 4
            assert owner.request("POST", path+"/unarchive", {"version": 4})["category"] == active
            foreign.request("GET", path, status=404)
            foreign.request("POST", path+"/archive", {"version": 4}, 404)
            foreign.request("DELETE", path, {"version": 4}, 404)
            owner.request("POST", path+"/archive", {"version": 4}, 403, csrf=False)
            owner.request("POST", path+"/unarchive", {"version": 4}, 403, origin="https://evil.invalid")
            owner.request("PATCH", path, {"version": 4, **metadata, "type": "expense"}, 400)
            owner.request("POST", path+"/archive", {"version": 4, "ownerId": "forbidden"}, 400)
            owner.request("POST", "/api/categories", {"type": kind, **metadata, "icon": "unknown"}, 422)
            owner.request("POST", "/api/categories", {"type": kind, **metadata, "color": "#ffffff"}, 422)
            owner.request("DELETE", "/api/categories/"+replacement["id"], {"version": 1}, 204)
            owner.request("DELETE", "/api/categories/"+replacement["id"], {"version": 1}, 404)
            passed(kind+" normalized uniqueness stale all mutations collision recovery response-body loss read and guarded eligible delete")
            payload = {"categoryId": c["id"], "amountMinor": "100", "occurredAt": instant, ("destinationAccountId" if kind=="income" else "sourceAccountId"): account}
            txn = owner.request("POST", "/api/transactions/"+kind, payload, 201, key="par239-"+str(uuid.uuid4()))
            used = detail(c)
            assert used["hasBeenUsed"] and used["version"] == 4
            expected_balance = 1100 if kind == "income" else 1000
            financial_oracle(kind, txn["id"], c["id"], expected_balance)
            financial_before = financial_snapshot()
            owner.request("POST", path+"/archive", {"version": 4})
            assert financial_snapshot() == financial_before, "Archive changed persisted financial rows/accounts/claims"
            financial_oracle(kind, txn["id"], c["id"], expected_balance)
            owner.request("POST", path+"/unarchive", {"version": 5})
            assert financial_snapshot() == financial_before, "Unarchive changed persisted financial rows/accounts/claims"
            financial_oracle(kind, txn["id"], c["id"], expected_balance)
            owner.request("POST", path+"/archive", {"version": 6})
            assert financial_snapshot() == financial_before, "second Archive changed financial state"
            assert all(row["id"] != c["id"] for row in owner.request("GET", "/api/categories/"+kind))
            assert owner.request("GET", "/api/transactions/"+txn["id"])["categoryArchived"]
            options = owner.request("GET", "/api/transactions/filter-options")
            assert any(row["id"] == c["id"] and row["archived"] and row["name"] == "Recovered "+kind for row in options["categories"])
            preferences = owner.request("GET", "/api/transactions/form-preferences?type="+kind)
            assert c["id"] not in preferences["categoryIds"]
            owner.request("POST", "/api/transactions/"+kind, payload, 422, key="par239-"+str(uuid.uuid4()))
            edited = owner.request("PATCH", "/api/transactions/"+txn["id"], {"version": 1, "type": kind, **payload, "note": "historical archived reference"})
            assert edited["version"] == 2
            moved = create(kind, "Moved "+kind)
            payload["categoryId"] = moved["id"]
            owner.request("PATCH", "/api/transactions/"+txn["id"], {"version": 2, "type": kind, **payload})
            owner.request("DELETE", path, {"version": 7}, 422)
            deleted = owner.request("DELETE", "/api/transactions/"+txn["id"], {"version": 3})
            owner.request("DELETE", "/api/categories/"+moved["id"], {"version": 1}, 422)
            restored = owner.request("POST", "/api/transactions/undo", {"undoToken": deleted["undoToken"]})
            assert restored["version"] == 5
            assert sql(f"SELECT first_used_at IS NOT NULL AND version=7 FROM categories WHERE user_id='{identity}' AND id='{c['id']}';") == "t"
            passed(kind+" archive used active-only picker historical edit move Delete Undo permanent marker SQL oracle")
        assert foreign.request("GET", "/api/categories/management")["categories"] == []
        owner.request("GET", "/api/categories/00000000-0000-0000-0000-000000000000", status=404)
        assert create("income", "Same name")["type"] == "income"
        assert create("expense", "Same name")["type"] == "expense"
        foreign.request("POST", "/api/onboarding/prepare", status=204)
        foreign.request("POST", "/api/categories", {"type": "income", **metadata, "name": "Same name"}, 201)
        report["unknownOutcome"] = "Archive response bodies discarded; detail and persisted SQL read before any new intent. No category receipt or automatic retry."
        report["supportingProof"] = "Deterministic PostgreSQL races and injected failures are separate tests; this HTTPS driver does not inject database faults."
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
    parser.add_argument("--ca", type=Path, default=ROOT/"infra/.state/caddy-root.crt")
    parser.add_argument("--report", type=Path, default=ROOT/".audit/ft19a/https.json")
    parser.add_argument("--clone-auth-fixture", action="store_true")
    args = parser.parse_args()
    assert args.report.resolve().is_relative_to((ROOT/".audit").resolve()), "report must stay ignored"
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
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    if report["status"] != "passed":
        raise SystemExit(1)
    print(f"PASS {len(report['checks'])} checks, {report['httpsRequests']} verified HTTPS requests, guarded cleanup complete")


if __name__ == "__main__":
    main()

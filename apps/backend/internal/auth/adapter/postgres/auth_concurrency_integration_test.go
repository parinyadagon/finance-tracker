package postgres_test

import (
	"context"
	"database/sql"
	"errors"
	"net/url"
	"os"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"

	"github.com/jmoiron/sqlx"
)

type verifiedPasswordBarrier struct {
	verified chan string
	resume   chan struct{}
}

func (v *verifiedPasswordBarrier) Verify(ctx context.Context, password, hash string) (bool, error) {
	matched := password == "old-password" && hash == "old-hash"
	select {
	case v.verified <- hash:
	case <-ctx.Done():
		return false, ctx.Err()
	}
	select {
	case <-v.resume:
		return matched, nil
	case <-ctx.Done():
		return false, ctx.Err()
	}
}

func TestLoginServiceRejectsVerifiedPasswordAfterConcurrentPasswordChange(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	otherUserID := insertLoginUser(t, migrator, "bob", "Bob@example.com", "other-hash")
	changeSession := application.HashSessionToken("password-change-session")
	previousSession := application.HashSessionToken("other-owner-presented-session")
	insertLoginSession(t, migrator, userID, changeSession)
	insertLoginSession(t, migrator, otherUserID, previousSession)

	ipPolicy, err := application.NewRateLimitPolicy(20, 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	accountPolicy, err := application.NewRateLimitPolicy(5, 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	delayPolicy, err := application.NewProgressiveDelayPolicy(250*time.Millisecond, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	verifier := &verifiedPasswordBarrier{verified: make(chan string, 1), resume: make(chan struct{})}
	guard := application.NewRateLimitGuard(authpostgres.NewRateLimitRepository(runtime), application.RateLimitHMACSecret{1})
	service := application.NewLoginService(guard, authpostgres.NewLoginRepository(runtime), verifier,
		"dummy-hash", ipPolicy, accountPolicy, delayPolicy)
	type loginOutcome struct {
		result application.LoginResult
		err    error
	}
	done := make(chan loginOutcome, 1)
	go func() {
		result, err := service.Login(ctx, application.LoginCommand{
			Identifier: "alice", Password: "old-password", ClientIP: "127.0.0.1",
			RequestID: "login-stale-password", PreviousSessionToken: "other-owner-presented-session",
		})
		done <- loginOutcome{result: result, err: err}
	}()
	select {
	case hash := <-verifier.verified:
		if hash != "old-hash" {
			t.Fatalf("verified hash = %q; want old-hash", hash)
		}
	case <-ctx.Done():
		t.Fatal("login did not reach password verification barrier")
	}
	if err := authpostgres.NewPasswordChangeRepository(runtime).Change(ctx, application.PasswordChange{
		SessionTokenHash: changeSession, PasswordHash: "new-hash", RequestID: "change-before-login-authenticate",
	}); err != nil {
		t.Fatal(err)
	}
	close(verifier.resume)
	var outcome loginOutcome
	select {
	case outcome = <-done:
	case <-ctx.Done():
		t.Fatal("login did not finish after password change committed")
	}
	if !errors.Is(outcome.err, application.ErrLoginFailed) {
		t.Errorf("Login error = %v; want ErrLoginFailed", outcome.err)
	}
	var failure *application.LoginFailureError
	if !errors.As(outcome.err, &failure) || failure.Delay != 250*time.Millisecond {
		t.Errorf("Login failure = %#v; want generic failure with 250ms delay", failure)
	}
	if outcome.err != nil && outcome.err.Error() != application.ErrLoginFailed.Error() {
		t.Errorf("Login exposed non-generic error = %q", outcome.err.Error())
	}
	if outcome.result != (application.LoginResult{}) {
		t.Errorf("rejected login returned a nonempty result; session token present = %t", outcome.result.SessionToken != "")
	}
	var passwordHash string
	if err := migrator.GetContext(ctx, &passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	var userSessions, previousSessions int
	if err := migrator.GetContext(ctx, &userSessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if err := migrator.GetContext(ctx, &previousSessions, `SELECT count(*) FROM sessions WHERE token_hash = $1`, previousSession[:]); err != nil {
		t.Fatal(err)
	}
	if passwordHash != "new-hash" || userSessions != 0 || previousSessions != 1 {
		t.Errorf("password/user sessions/presented session = %q/%d/%d; want new-hash/0/1", passwordHash, userSessions, previousSessions)
	}
	var reservations []struct {
		Scope   string `db:"scope"`
		Outcome string `db:"outcome"`
	}
	if err := migrator.SelectContext(ctx, &reservations, `SELECT scope, outcome FROM auth_rate_limit_attempts
		WHERE request_id = 'login-stale-password' ORDER BY scope`); err != nil {
		t.Fatal(err)
	}
	if len(reservations) != 2 || reservations[0].Scope != "login_account" || reservations[1].Scope != "login_ip" ||
		reservations[0].Outcome != "failure" || reservations[1].Outcome != "failure" {
		t.Errorf("stale login reservations = %#v; want account/IP failure", reservations)
	}
	var events []struct {
		UserID   string `db:"user_id"`
		Outcome  string `db:"outcome"`
		Metadata string `db:"metadata"`
	}
	if err := migrator.SelectContext(ctx, &events, `SELECT user_id, outcome, metadata::text AS metadata FROM security_events
		WHERE request_id = 'login-stale-password' AND event_type = 'login'`); err != nil {
		t.Fatal(err)
	}
	if len(events) != 1 || events[0].UserID != userID || events[0].Outcome != "failure" || events[0].Metadata != "{}" {
		t.Errorf("stale login events = %#v; want one safe failure", events)
	}
}

func TestPasswordChangeRepositorySerializesDistinctSessionsWithoutDeadlock(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	tokens := []application.TokenHash{
		application.HashSessionToken("distinct-session-a"),
		application.HashSessionToken("distinct-session-b"),
	}
	for _, token := range tokens {
		insertLoginSession(t, migrator, userID, token)
	}
	blocker, blockerPID := holdPasswordChangeUserLock(t, ctx, migrator, userID)
	defer blocker.Rollback()
	type changeOutcome struct {
		index int
		err   error
	}
	done := make(chan changeOutcome, 2)
	var workerPIDs [2]int
	for i := range tokens {
		worker, pid := singleConnectionAuthRuntime(t, ctx, migrator)
		workerPIDs[i] = pid
		go func() {
			err := authpostgres.NewPasswordChangeRepository(worker).Change(ctx, application.PasswordChange{
				SessionTokenHash: tokens[i], PasswordHash: "new-hash-" + string(rune('a'+i)),
				RequestID: "distinct-password-change-" + string(rune('a'+i)),
			})
			done <- changeOutcome{index: i, err: err}
		}()
	}
	waitForAuthUserLockWaiters(t, ctx, runtime, blockerPID, workerPIDs[0], workerPIDs[1], 2)
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	succeeded, unauthenticated, winner := 0, 0, -1
	for range tokens {
		select {
		case outcome := <-done:
			switch {
			case outcome.err == nil:
				succeeded++
				winner = outcome.index
			case errors.Is(outcome.err, application.ErrUnauthenticated):
				unauthenticated++
			default:
				t.Errorf("Change session %d error = %v; want success or ErrUnauthenticated", outcome.index, outcome.err)
			}
		case <-ctx.Done():
			t.Fatal("password changes did not finish after user lock release")
		}
	}
	if succeeded != 1 || unauthenticated != 1 {
		t.Fatalf("success/unauthenticated = %d/%d; want 1/1", succeeded, unauthenticated)
	}
	var passwordHash string
	if err := migrator.GetContext(ctx, &passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if want := "new-hash-" + string(rune('a'+winner)); passwordHash != want {
		t.Errorf("password hash = %q; want winner hash %q", passwordHash, want)
	}
	var sessions int
	if err := migrator.GetContext(ctx, &sessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if sessions != 0 {
		t.Errorf("user sessions = %d; want 0", sessions)
	}
	for i := range tokens {
		outcome := "failure"
		if i == winner {
			outcome = "success"
		}
		assertPasswordChangeEvent(t, migrator, "distinct-password-change-"+string(rune('a'+i)), outcome, i == winner)
	}
}

func TestLoginRepositoryAuthenticatesCurrentPasswordAfterPasswordChange(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	changeToken := application.HashSessionToken("current-password-change-session")
	insertLoginSession(t, migrator, userID, changeToken)
	if err := authpostgres.NewPasswordChangeRepository(runtime).Change(ctx, application.PasswordChange{
		SessionTokenHash: changeToken, PasswordHash: "new-hash", RequestID: "change-before-current-login",
	}); err != nil {
		t.Fatal(err)
	}
	repository := authpostgres.NewLoginRepository(runtime)
	currentAccount, err := repository.FindAccount(ctx, "alice")
	if err != nil {
		t.Fatal(err)
	}
	if currentAccount.PasswordHash != "new-hash" {
		t.Fatal("account lookup did not return the changed password hash")
	}
	newToken := application.HashSessionToken("login-with-current-password")
	expiresAt, err := repository.Authenticate(ctx, application.LoginSuccess{
		Account: currentAccount, SessionTokenHash: newToken, RequestID: "login-with-current-password",
	})
	if err != nil || expiresAt.IsZero() {
		t.Fatalf("current-password login error = %v; expiry present = %t", err, !expiresAt.IsZero())
	}
	var sessions, successEvents int
	if err := migrator.GetContext(ctx, &sessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if err := migrator.GetContext(ctx, &successEvents, `SELECT count(*) FROM security_events
		WHERE request_id = 'login-with-current-password' AND event_type = 'login' AND outcome = 'success' AND user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if sessions != 1 || successEvents != 1 {
		t.Errorf("sessions/Login success events = %d/%d; want 1/1", sessions, successEvents)
	}
}

func TestPasswordChangeRepositoryRevalidatesSessionAfterWaitingForUserLock(t *testing.T) {
	for _, invalidation := range []string{"revoked", "expired"} {
		t.Run(invalidation, func(t *testing.T) {
			migrator, runtime := isolatedAuthDatabase(t)
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
			token := application.HashSessionToken("waiting-session-" + invalidation)
			insertLoginSession(t, migrator, userID, token)
			blocker, blockerPID := holdPasswordChangeUserLock(t, ctx, migrator, userID)
			defer blocker.Rollback()
			worker, workerPID := singleConnectionAuthRuntime(t, ctx, migrator)
			done := make(chan error, 1)
			go func() {
				done <- authpostgres.NewPasswordChangeRepository(worker).Change(ctx, application.PasswordChange{
					SessionTokenHash: token, PasswordHash: "new-hash", RequestID: "waiting-session-" + invalidation,
				})
			}()
			waitForAuthUserLockWaiters(t, ctx, runtime, blockerPID, workerPID, workerPID, 1)
			query := `DELETE FROM sessions WHERE token_hash = $1`
			if invalidation == "expired" {
				query = `UPDATE sessions SET expires_at = clock_timestamp() - interval '1 microsecond'
					WHERE token_hash = $1`
			}
			if _, err := blocker.ExecContext(ctx, query, token[:]); err != nil {
				t.Fatalf("invalidate session while change waits for user lock: %v", err)
			}
			if err := blocker.Commit(); err != nil {
				t.Fatal(err)
			}
			select {
			case err := <-done:
				if !errors.Is(err, application.ErrUnauthenticated) {
					t.Errorf("Change error = %v; want ErrUnauthenticated", err)
				}
			case <-ctx.Done():
				t.Fatal("password change did not finish after invalidation")
			}
			var passwordHash string
			if err := migrator.GetContext(ctx, &passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
				t.Fatal(err)
			}
			if passwordHash != "old-hash" {
				t.Errorf("password hash = %q; want old-hash", passwordHash)
			}
			assertPasswordChangeEvent(t, migrator, "waiting-session-"+invalidation, "failure", false)
		})
	}
}

func TestPasswordChangeRepositoryRejectsSessionExpiringDuringSessionLockWait(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	token := application.HashSessionToken("expires-during-session-lock-wait")
	insertLoginSession(t, migrator, userID, token)
	if _, err := migrator.ExecContext(ctx, `UPDATE sessions SET expires_at = clock_timestamp() + interval '2 seconds'
		WHERE token_hash = $1`, token[:]); err != nil {
		t.Fatal(err)
	}
	blocker, err := migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback()
	var blockerPID int
	if err := blocker.GetContext(ctx, &blockerPID, `SELECT pg_backend_pid()`); err != nil {
		t.Fatal(err)
	}
	var lockedUserID string
	if err := blocker.GetContext(ctx, &lockedUserID, `SELECT user_id FROM sessions WHERE token_hash = $1 FOR UPDATE`, token[:]); err != nil {
		t.Fatal(err)
	}
	worker, workerPID := singleConnectionAuthRuntime(t, ctx, migrator)
	done := make(chan error, 1)
	go func() {
		done <- authpostgres.NewPasswordChangeRepository(worker).Change(ctx, application.PasswordChange{
			SessionTokenHash: token, PasswordHash: "new-hash", RequestID: "expires-during-session-lock-wait",
		})
	}()
	waitForAuthUserLockWaiters(t, ctx, runtime, blockerPID, workerPID, workerPID, 1)
	var active bool
	if err := migrator.GetContext(ctx, &active, `SELECT expires_at > clock_timestamp() FROM sessions WHERE token_hash = $1`, token[:]); err != nil {
		t.Fatal(err)
	}
	if !active {
		t.Fatal("session expired before the session lock wait was observed")
	}
	waitForAuthSessionExpiry(t, ctx, migrator, token)
	if err := blocker.Commit(); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if !errors.Is(err, application.ErrUnauthenticated) {
			t.Errorf("Change error = %v; want ErrUnauthenticated", err)
		}
	case <-ctx.Done():
		t.Fatal("password change did not finish after session lock release")
	}
	assertUnchangedAuthPassword(t, ctx, migrator, userID)
	var sessions int
	if err := migrator.GetContext(ctx, &sessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if sessions != 1 {
		t.Errorf("user sessions = %d; want unchanged expired session", sessions)
	}
	assertPasswordChangeEvent(t, migrator, "expires-during-session-lock-wait", "failure", false)
}

func TestPasswordChangeUserLockAllowsLogoutEventWhileWaitingForSession(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	token := application.HashSessionToken("logout-during-password-change")
	insertLoginSession(t, migrator, userID, token)
	logout, err := runtime.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		t.Fatal(err)
	}
	defer logout.Rollback()
	var logoutPID int
	if err := logout.GetContext(ctx, &logoutPID, `SELECT pg_backend_pid()`); err != nil {
		t.Fatal(err)
	}
	var revokedUserID string
	if err := logout.GetContext(ctx, &revokedUserID, `DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id`, token[:]); err != nil {
		t.Fatal(err)
	}
	worker, workerPID := singleConnectionAuthRuntime(t, ctx, migrator)
	done := make(chan error, 1)
	go func() {
		done <- authpostgres.NewPasswordChangeRepository(worker).Change(ctx, application.PasswordChange{
			SessionTokenHash: token, PasswordHash: "new-hash", RequestID: "change-during-logout",
		})
	}()
	waitForAuthUserLockWaiters(t, ctx, migrator, logoutPID, workerPID, workerPID, 1)
	if _, err := logout.ExecContext(ctx, `INSERT INTO security_events
		(user_id, event_type, outcome, request_id)
		VALUES ($1, 'logout', $2, $3)`, revokedUserID, "success", "logout-during-change"); err != nil {
		t.Fatalf("Logout event failed while Change waited for its session: %v", err)
	}
	if err := logout.Commit(); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if !errors.Is(err, application.ErrUnauthenticated) {
			t.Errorf("Change error = %v; want ErrUnauthenticated", err)
		}
	case <-ctx.Done():
		t.Fatal("password change did not finish after Logout committed")
	}
	assertUnchangedAuthPassword(t, ctx, migrator, userID)
	var sessions, logoutEvents int
	if err := migrator.GetContext(ctx, &sessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if err := migrator.GetContext(ctx, &logoutEvents, `SELECT count(*) FROM security_events
		WHERE request_id = 'logout-during-change' AND event_type = 'logout' AND outcome = 'success' AND user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if sessions != 0 || logoutEvents != 1 {
		t.Errorf("sessions/Logout success events = %d/%d; want 0/1", sessions, logoutEvents)
	}
	assertPasswordChangeEvent(t, migrator, "change-during-logout", "failure", false)
}

func assertUnchangedAuthPassword(t *testing.T, ctx context.Context, db *sqlx.DB, userID string) {
	t.Helper()
	var unchanged bool
	if err := db.GetContext(ctx, &unchanged, `SELECT password_hash = 'old-hash' FROM users WHERE id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if !unchanged {
		t.Error("rejected password change changed the stored password")
	}
}

func waitForAuthSessionExpiry(t *testing.T, ctx context.Context, db *sqlx.DB, token application.TokenHash) {
	t.Helper()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		var expired bool
		if err := db.GetContext(ctx, &expired, `SELECT expires_at <= clock_timestamp() FROM sessions WHERE token_hash = $1`, token[:]); err != nil {
			t.Fatal(err)
		}
		if expired {
			return
		}
		select {
		case <-ticker.C:
		case <-ctx.Done():
			t.Fatal("session did not expire before the bounded wait ended")
		}
	}
}

func singleConnectionAuthRuntime(t *testing.T, ctx context.Context, migrator *sqlx.DB) (*sqlx.DB, int) {
	t.Helper()
	var schema string
	if err := migrator.GetContext(ctx, &schema, `SELECT current_schema()`); err != nil {
		t.Fatal(err)
	}
	parsed, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	query := parsed.Query()
	query.Set("search_path", schema)
	parsed.RawQuery = query.Encode()
	db, err := platformpostgres.Open(parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	t.Cleanup(func() { _ = db.Close() })
	var pid int
	if err := db.GetContext(ctx, &pid, `SELECT pg_backend_pid()`); err != nil {
		t.Fatal(err)
	}
	return db, pid
}

func holdPasswordChangeUserLock(t *testing.T, ctx context.Context, db *sqlx.DB, userID string) (*sqlx.Tx, int) {
	t.Helper()
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback() })
	var pid int
	if err := tx.GetContext(ctx, &pid, `SELECT pg_backend_pid()`); err != nil {
		t.Fatal(err)
	}
	var lockedUserID string
	if err := tx.GetContext(ctx, &lockedUserID, `SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE`, userID); err != nil {
		t.Fatal(err)
	}
	return tx, pid
}

func waitForAuthUserLockWaiters(t *testing.T, ctx context.Context, db *sqlx.DB, blockerPID, firstPID, secondPID, want int) {
	t.Helper()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		var waiting int
		if err := db.GetContext(ctx, &waiting, `WITH RECURSIVE blocking(waiter, blocker) AS (
			SELECT activity.pid, blockers.pid FROM pg_stat_activity AS activity
			CROSS JOIN LATERAL unnest(pg_blocking_pids(activity.pid)) AS blockers(pid)
			WHERE activity.pid IN ($1, $2)
			UNION
			SELECT blocking.waiter, blockers.pid FROM blocking
			CROSS JOIN LATERAL unnest(pg_blocking_pids(blocking.blocker)) AS blockers(pid)
		) SELECT count(DISTINCT waiter) FROM blocking WHERE blocker = $3`, firstPID, secondPID, blockerPID); err != nil {
			t.Fatal(err)
		}
		if waiting == want {
			var activity []struct {
				PID      int    `db:"pid"`
				Blockers string `db:"blockers"`
				Query    string `db:"query"`
			}
			if err := db.SelectContext(ctx, &activity, `SELECT pid, pg_blocking_pids(pid)::text AS blockers, query
				FROM pg_stat_activity WHERE pid IN ($1, $2) ORDER BY pid`, firstPID, secondPID); err != nil {
				t.Fatal(err)
			}
			for _, worker := range activity {
				t.Logf("worker PID %d blocked by %s before releasing user lock PID %d; SQL without bind values: %s",
					worker.PID, worker.Blockers, blockerPID, worker.Query)
			}
			return
		}
		select {
		case <-ticker.C:
		case <-ctx.Done():
			t.Fatalf("user lock waiters = %d; want %d before releasing blocker %d", waiting, want, blockerPID)
		}
	}
}

package postgres_test

import (
	"context"
	"errors"
	"testing"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jackc/pgx/v5"
)

func TestPasswordChangeAdmissionUsesCalendarDaysAcrossDST(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertUser(t, migrator)
	var schema string
	if err := migrator.Get(&schema, `SELECT current_schema()`); err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Exec(`CREATE FUNCTION statement_timestamp() RETURNS timestamptz
		LANGUAGE sql IMMUTABLE AS $$ SELECT '2026-03-09 12:00:00 America/New_York'::timestamptz $$`); err != nil {
		t.Fatal(err)
	}
	runtime.SetMaxOpenConns(1)
	if _, err := runtime.Exec(`SET search_path TO ` + pgx.Identifier{schema}.Sanitize() + `, pg_catalog`); err != nil {
		t.Fatal(err)
	}
	if _, err := runtime.Exec(`SET TIME ZONE 'America/New_York'`); err != nil {
		t.Fatal(err)
	}
	var absoluteHours, idleHours int
	if err := runtime.Get(&absoluteHours, `SELECT extract(epoch FROM
		(statement_timestamp() - (statement_timestamp() - make_interval(days => 30))))::int / 3600`); err != nil {
		t.Fatal(err)
	}
	if err := runtime.Get(&idleHours, `SELECT extract(epoch FROM
		(statement_timestamp() - (statement_timestamp() - make_interval(days => 7))))::int / 3600`); err != nil {
		t.Fatal(err)
	}
	if absoluteHours != 719 || idleHours != 167 {
		t.Fatalf("DST fixture absolute/idle hours = %d/%d; want 719/167", absoluteHours, idleHours)
	}
	repository := authpostgres.NewPasswordChangeRepository(runtime)
	for _, policy := range []string{"absolute", "idle"} {
		for _, boundary := range []struct {
			name   string
			delta  int
			active bool
		}{
			{name: "before expiry", delta: 1, active: true},
			{name: "at expiry"},
			{name: "after expiry", delta: -1},
		} {
			t.Run(policy+"/"+boundary.name, func(t *testing.T) {
				hash := application.HashSessionToken(policy + boundary.name)
				created, lastSeen := "2026-03-08 12:00:00 America/New_York", "2026-03-09 11:00:00 America/New_York"
				createdDelta, idleDelta := 0, 0
				if policy == "absolute" {
					created, createdDelta = "2026-02-07 12:00:00 America/New_York", boundary.delta
				} else {
					created, lastSeen, idleDelta = "2026-03-01 12:00:00 America/New_York", "2026-03-02 12:00:00 America/New_York", boundary.delta
				}
				if _, err := migrator.Exec(`INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
					VALUES ($1, $2, $3::timestamptz + $4 * interval '1 microsecond',
					$5::timestamptz + $6 * interval '1 microsecond', '2026-03-10 12:00:00 America/New_York')`,
					hash[:], userID, created, createdDelta, lastSeen, idleDelta); err != nil {
					t.Fatal(err)
				}
				before := admissionPersistedState(t, migrator)
				err := repository.CheckActiveSession(context.Background(), hash)
				if boundary.active && err != nil || !boundary.active && !errors.Is(err, application.ErrUnauthenticated) {
					t.Fatalf("calendar admission active=%v error=%v", boundary.active, err)
				}
				if admissionPersistedState(t, migrator) != before {
					t.Fatal("calendar admission touched state")
				}
				requestID := "calendar-" + policy + "-" + boundary.name
				if err := repository.RecordFailure(context.Background(), application.PasswordChangeFailure{
					SessionTokenHash: hash, RequestID: requestID,
				}); err != nil {
					t.Fatal(err)
				}
				assertPasswordChangeEvent(t, migrator, requestID, "failure", boundary.active)
				err = repository.Change(context.Background(), application.PasswordChange{
					SessionTokenHash: hash, PasswordHash: "calendar-hash", RequestID: requestID + "-mutation",
				})
				if boundary.active && err != nil || !boundary.active && !errors.Is(err, application.ErrUnauthenticated) {
					t.Fatalf("calendar mutation active=%v error=%v", boundary.active, err)
				}
			})
		}
	}
}

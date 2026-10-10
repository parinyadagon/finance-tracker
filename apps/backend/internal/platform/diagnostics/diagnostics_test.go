package diagnostics

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

type hostileError struct{}

func (hostileError) Error() string { panic("RAW_ERROR_SECRET") }

type cyclicError []error

func (e cyclicError) Error() string   { panic("RAW_CYCLE_SECRET") }
func (e cyclicError) Unwrap() []error { return e }

func TestSafeFailurePreservesCauseAndFormatting(t *testing.T) {
	cause := &pgconn.PgError{Code: "XX000", Message: "CREDENTIAL_SECRET", Detail: "TOKEN_SECRET", Where: "QUERY_SECRET", Hint: "HINT_SECRET", ConstraintName: "CONSTRAINT_SECRET"}
	failure := Failure(AuthLoginAccountLookup, cause)
	var driver *pgconn.PgError
	if !errors.As(failure, &driver) || driver != cause {
		t.Fatal("driver cause was lost")
	}
	for _, format := range []string{"%s", "%v", "%+v", "%#v", "%q"} {
		got := fmt.Sprintf(format, failure)
		if got != "login account lookup failed" {
			t.Fatalf("format %s = %q", format, got)
		}
	}
	for _, cause := range []error{context.Canceled, context.DeadlineExceeded} {
		if !errors.Is(Failure(AuthCurrentSessionQuery, cause), cause) {
			t.Fatal("context cause was lost")
		}
	}
	var logs bytes.Buffer
	snapshot := Inspect(failure, HTTPRequest)
	cause.Code = "08006"
	cause.Message = "MUTATED_SECRET"
	slog.New(slog.NewJSONHandler(&logs, nil)).Info("test", "failure", failure, "snapshot", snapshot)
	if strings.Contains(logs.String(), "SECRET") {
		t.Fatal("cause leaked")
	}
	if !strings.Contains(logs.String(), `"snapshot":{"operation":"auth.login_account_lookup","category":"database"}`) {
		t.Fatal("summary changed with cause")
	}
}

func TestInspectClassificationAndBounds(t *testing.T) {
	for _, test := range []struct {
		name     string
		cause    error
		category string
	}{
		{"timeout", fmt.Errorf("hidden: %w", context.DeadlineExceeded), "timeout"},
		{"canceled", errors.Join(hostileError{}, context.Canceled), "canceled"},
		{"database", &pgconn.PgError{Code: "23505", Detail: "SECRET"}, "database"},
		{"connection", &pgconn.PgError{Code: "08006", Message: "SECRET"}, "database_connection"},
		{"spoofed SQLSTATE", &pgconn.PgError{Code: "08SECRET"}, "database"},
		{"hostile", hostileError{}, "database"},
	} {
		t.Run(test.name, func(t *testing.T) {
			summary := Inspect(Failure(AuthCurrentSessionQuery, test.cause), HTTPRequest)
			if summary.category != test.category || summary.operation != AuthCurrentSessionQuery {
				t.Fatalf("diagnostic = %v", summary)
			}
		})
	}
	cycle := make(cyclicError, 1)
	cycle[0] = cycle
	summary := Inspect(cycle, Operation(65535))
	if summary.operation != Unknown || summary.category != "internal" {
		t.Fatalf("cycle diagnostic = %v", summary)
	}
	wide := make(cyclicError, 200)
	for i := range wide {
		wide[i] = hostileError{}
	}
	_ = Inspect(wide, HTTPRequest)
	wide[0] = Failure(AuthCurrentSessionQuery, wide)
	wide[1] = wide
	_ = Inspect(wide, HTTPRequest)
	if got := Failure(Operation(65535), hostileError{}).Error(); got != "internal failure" {
		t.Fatal(got)
	}
	if got := Inspect(Failure(HTTPPanic, nil), HTTPRequest); got.category != "panic" {
		t.Fatal(got)
	}
	nested := Failure(HealthReady, Failure(AuthSchemaQuery, context.Canceled))
	if got := Inspect(nested, HTTPRequest); got.operation != AuthSchemaQuery || got.category != "canceled" {
		t.Fatal(got)
	}
	nested = Failure(MigrationPrepareMigrationPrivileges, Failure(MigrationCurrentSchemaQuery, hostileError{}))
	if got := Inspect(nested, MigrateCommand); got.operation != MigrationCurrentSchemaQuery {
		t.Fatal(got)
	}
}

func TestNetworkFailureRequiresDatabaseEvidence(t *testing.T) {
	cause := &net.OpError{Op: "write", Net: "tcp", Err: errors.New("NETWORK_SECRET")}
	if summary := Inspect(cause, HTTPRequest); summary.category != "internal" {
		t.Fatalf("HTTP network failure classified as %v", summary)
	}
	if summary := Inspect(Failure(AuthCurrentSessionQuery, cause), HTTPRequest); summary.category != "database_connection" {
		t.Fatalf("DB network failure classified as %v", summary)
	}
}

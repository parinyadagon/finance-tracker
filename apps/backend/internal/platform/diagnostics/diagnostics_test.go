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

func TestFinancialCauseEvidenceHasOrderIndependentPriority(t *testing.T) {
	if got := Inspect(context.DeadlineExceeded, HTTPPanic); got.category != "panic" {
		t.Fatalf("panic fallback = %v", got)
	}
	causes := []error{
		Failure(HTTPPanic, hostileError{}), context.DeadlineExceeded, context.Canceled,
		&pgconn.PgError{Code: "08006"}, &pgconn.PgError{Code: "40P01"},
		&pgconn.PgError{Code: "55P03"}, &pgconn.PgError{Code: "57014", Message: "statement timeout SECRET"},
		&pgconn.PgError{Code: "23505"}, hostileError{},
	}
	categories := []string{"panic", "timeout", "canceled", "database_connection", "deadlock", "lock_unavailable", "query_canceled", "database", "database"}
	for i, cause := range causes {
		for j := i; j < len(causes); j++ {
			for _, joined := range []error{errors.Join(cause, causes[j]), errors.Join(causes[j], cause)} {
				summary := Inspect(Failure(LedgerIncomeCommit, joined), HTTPRequest)
				if summary.category != categories[i] {
					t.Fatalf("evidence indices %d/%d = %v", i, j, summary)
				}
			}
		}
	}
	network := &net.OpError{Op: "write", Net: "tcp", Err: hostileError{}}
	for _, cause := range []error{errors.Join(network, &pgconn.PgError{Code: "23505"}), errors.Join(&pgconn.PgError{Code: "23505"}, network)} {
		if summary := Inspect(cause, HTTPRequest); summary.category != "database_connection" {
			t.Fatalf("joined database evidence = %v", summary)
		}
	}
}

func TestConnectionSQLSTATEAllowlistIsExact(t *testing.T) {
	for _, code := range []string{"08000", "08001", "08003", "08004", "08006", "08007", "08P01", "57P01", "57P02", "57P03"} {
		if got := Inspect(&pgconn.PgError{Code: code}, HTTPRequest); got.category != "database_connection" {
			t.Fatalf("allowed %s = %v", code, got)
		}
	}
	for _, code := range []string{"08002", "08005", "08P02", "57P04", "08006SECRET", " 08006", "08006 ", "57", ""} {
		if got := Inspect(&pgconn.PgError{Code: code}, HTTPRequest); got.category != "database" {
			t.Fatalf("unlisted %q = %v", code, got)
		}
	}
}

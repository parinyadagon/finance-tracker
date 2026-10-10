package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestFIX06RepositoryPreservesRealPostgresFailures(t *testing.T) {
	admin, db := isolatedAuthDatabase(t)
	repo := authpostgres.NewSessionRepository(db)
	token := application.HashSessionToken("TOKEN_SECRET")
	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := repo.Current(canceled, token)
	if !errors.Is(err, context.Canceled) || fmt.Sprint(diagnostics.Inspect(err, diagnostics.HTTPRequest)) != "auth.current_session_query: canceled" {
		t.Fatalf("cancellation cause or classification missing: %v", err)
	}
	blocker, e := admin.BeginTxx(context.Background(), nil)
	if e != nil {
		t.Fatal(e)
	}
	defer blocker.Rollback()
	if _, e = blocker.Exec(`LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE`); e != nil {
		t.Fatal(e)
	}
	deadline, stop := context.WithTimeout(context.Background(), 80*time.Millisecond)
	defer stop()
	_, err = repo.Current(deadline, token)
	if !errors.Is(err, context.DeadlineExceeded) || fmt.Sprint(diagnostics.Inspect(err, diagnostics.HTTPRequest)) != "auth.current_session_query: timeout" {
		t.Fatalf("deadline cause or classification missing: %v", err)
	}
	if e = blocker.Rollback(); e != nil {
		t.Fatal(e)
	}
	listener, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	address := listener.Addr().String()
	listener.Close()
	unavailable, e := platformpostgres.Open("postgres://user:PASSWORD_SECRET@" + address + "/finance?sslmode=disable&connect_timeout=1")
	if e != nil {
		t.Fatal(e)
	}
	defer unavailable.Close()
	_, err = authpostgres.NewSessionRepository(unavailable).Current(context.Background(), token)
	var connection *pgconn.ConnectError
	if !errors.As(err, &connection) || fmt.Sprint(diagnostics.Inspect(err, diagnostics.HTTPRequest)) != "auth.current_session_query: database_connection" || strings.Contains(fmt.Sprintf("%#v", err), "SECRET") {
		t.Fatal("real connection error cause/classification/safety failed")
	}
}

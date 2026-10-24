package postgres_test

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/postgres"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

func TestDriverConfigurationIsSanitized(t *testing.T) {
	_, err := postgres.Open("postgres://app:VERY_SECRET@localhost/finance?statement_cache_capacity=invalid")
	if err == nil || strings.Contains(err.Error(), "VERY_SECRET") {
		t.Fatal("driver configuration error was not sanitized")
	}
}

func TestRealPostgresReadiness(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL integration checks")
	}
	db, err := postgres.Open(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		t.Fatal("integration database is unavailable")
	}
	var one int
	if err := db.GetContext(ctx, &one, "SELECT $1::integer", 1); err != nil || one != 1 {
		t.Fatal("SQLx parameterized query failed")
	}
	server := httpapi.New(health.New(db, authpostgres.NewSchemaChecker(db), time.Second), slog.New(slog.NewJSONHandler(io.Discard, nil)),
		httpapi.SecurityOptions{Cookies: webcookie.NewPolicy(false), TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, httptest.NewRequest("GET", "/api/health/ready", nil))
	if response.Code != 200 {
		t.Fatal("readiness failed against the real PostgreSQL connection")
	}
}

func TestStartupWithoutDatabase(t *testing.T) {
	// Reserve and close a loopback port to exercise the real driver's connection failure.
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := listener.Addr().String()
	listener.Close()
	dsn := &url.URL{Scheme: "postgres", Host: address, Path: "/finance",
		User: url.UserPassword("app", "VERY_SECRET"), RawQuery: "sslmode=disable"}
	db, err := postgres.Open(dsn.String())
	if err != nil {
		t.Fatal("opening a lazy pool should not require the database to be online")
	}
	defer db.Close()
	server := httpapi.New(health.New(db, authpostgres.NewSchemaChecker(db), time.Second), slog.New(slog.NewJSONHandler(io.Discard, nil)),
		httpapi.SecurityOptions{Cookies: webcookie.NewPolicy(false), TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	for _, tc := range []struct {
		path string
		code int
	}{{"/api/health/live", 200}, {"/api/health/ready", 503}} {
		response := httptest.NewRecorder()
		server.ServeHTTP(response, httptest.NewRequest("GET", tc.path, nil))
		if response.Code != tc.code || strings.Contains(response.Body.String(), "VERY_SECRET") {
			t.Fatal("API did not stay live with sanitized readiness during initial database unavailability")
		}
	}
}

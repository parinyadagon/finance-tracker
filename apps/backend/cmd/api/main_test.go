package main

import (
	"bytes"
	"context"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/platform/config"

	"github.com/jmoiron/sqlx"
)

func TestShutdownReleasesListener(t *testing.T) {
	reserved, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := reserved.Addr().String()
	reserved.Close()
	t.Setenv("HTTP_ADDR", address)
	t.Setenv("APP_ENV", "development")
	t.Setenv("TRUSTED_ORIGINS", "http://127.0.0.1:3000")
	t.Setenv("AUTH_RATE_LIMIT_HMAC_SECRET", "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")
	t.Setenv("DATABASE_URL", "postgres://app:VERY_SECRET@127.0.0.1:1/finance?sslmode=disable")
	var logs bytes.Buffer
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	finished := make(chan error, 1)
	go func() { finished <- run(ctx, slog.New(slog.NewJSONHandler(&logs, nil))) }()
	client := &http.Client{Timeout: time.Second}
	ready := false
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); {
		response, err := client.Get("http://" + address + "/api/health/live")
		if err == nil {
			response.Body.Close()
			ready = response.StatusCode == 200
			if ready {
				break
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !ready {
		t.Fatal("HTTP listener did not start while PostgreSQL was unavailable")
	}
	cancel()
	select {
	case err := <-finished:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(11 * time.Second):
		t.Fatal("shutdown exceeded its deadline")
	}
	listener, err := net.Listen("tcp", address)
	if err != nil {
		t.Fatal("shutdown left the listener occupied")
	}
	listener.Close()
	if !strings.Contains(logs.String(), "api_shutdown_complete") || strings.Contains(logs.String(), "VERY_SECRET") {
		t.Fatal("shutdown logging was missing or exposed credentials")
	}
}

func TestAPIHandlerExposesConfiguredSignUpAvailability(t *testing.T) {
	db, err := sqlx.Open("pgx", "postgres://unused:unused@127.0.0.1:1/unused?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var secret [32]byte
	secret[0] = 1
	handler, err := newAPIHandler(config.Config{
		Environment:                   "development",
		TrustedOrigins:                []string{"http://127.0.0.1:3000"},
		AuthRateLimitHMACSecret:       secret,
		SignUpEnabled:                 false,
		SignUpRateLimitAttempts:       5,
		SignUpRateLimitWindow:         time.Hour,
		LoginIPRateLimitAttempts:      20,
		LoginIPRateLimitWindow:        15 * time.Minute,
		LoginAccountRateLimitAttempts: 5,
		LoginAccountRateLimitWindow:   15 * time.Minute,
		LoginDelayBase:                250 * time.Millisecond,
		LoginDelayMax:                 2 * time.Second,
		ReadinessTimeout:              time.Second,
	}, db, slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)))
	if err != nil {
		t.Fatal(err)
	}
	response, err := http.Get(newTestServerURL(t, handler) + "/api/auth/sign-up")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("Sign Up availability status = %d; want 200", response.StatusCode)
	}
}

func TestAPIHandlerRegistersChangePasswordRoute(t *testing.T) {
	db, err := sqlx.Open("pgx", "postgres://unused:unused@127.0.0.1:1/unused?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var secret [32]byte
	secret[0] = 1
	handler, err := newAPIHandler(config.Config{
		Environment:                   "development",
		TrustedOrigins:                []string{"http://127.0.0.1:3000"},
		AuthRateLimitHMACSecret:       secret,
		SignUpEnabled:                 false,
		SignUpRateLimitAttempts:       5,
		SignUpRateLimitWindow:         time.Hour,
		LoginIPRateLimitAttempts:      20,
		LoginIPRateLimitWindow:        15 * time.Minute,
		LoginAccountRateLimitAttempts: 5,
		LoginAccountRateLimitWindow:   15 * time.Minute,
		LoginDelayBase:                250 * time.Millisecond,
		LoginDelayMax:                 2 * time.Second,
		ReadinessTimeout:              time.Second,
	}, db, slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)))
	if err != nil {
		t.Fatal(err)
	}
	for _, route := range handler.Router().Routes() {
		if route.Method == http.MethodPost && route.Path == "/api/auth/change-password" {
			return
		}
	}
	t.Fatal("POST /api/auth/change-password was not registered")
}

func TestAPIHandlerRegistersOnboardingAndAccountRoutes(t *testing.T) {
	db, err := sqlx.Open("pgx", "postgres://unused:unused@127.0.0.1:1/unused?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var secret [32]byte
	secret[0] = 1
	handler, err := newAPIHandler(config.Config{
		Environment: "development", TrustedOrigins: []string{"http://127.0.0.1:3000"},
		AuthRateLimitHMACSecret: secret, SignUpRateLimitAttempts: 5, SignUpRateLimitWindow: time.Hour,
		LoginIPRateLimitAttempts: 20, LoginIPRateLimitWindow: 15 * time.Minute,
		LoginAccountRateLimitAttempts: 5, LoginAccountRateLimitWindow: 15 * time.Minute,
		LoginDelayBase: 250 * time.Millisecond, LoginDelayMax: 2 * time.Second,
		ReadinessTimeout: time.Second,
	}, db, slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)))
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{
		"POST /api/transactions/income": false,
		"GET /api/categories/income":    false,
		"GET /api/transactions/recent":  false,
		"GET /api/transactions/:id":     false,
		"PATCH /api/transactions/:id":   false,
		"POST /api/onboarding/prepare":  false,
		"POST /api/onboarding/complete": false,
		"GET /api/accounts":             false,
	}
	for _, route := range handler.Router().Routes() {
		key := route.Method + " " + route.Path
		if _, exists := want[key]; exists {
			want[key] = true
		}
	}
	for route, registered := range want {
		if !registered {
			t.Fatalf("%s was not registered", route)
		}
	}
}

func newTestServerURL(t *testing.T, handler http.Handler) string {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return server.URL
}

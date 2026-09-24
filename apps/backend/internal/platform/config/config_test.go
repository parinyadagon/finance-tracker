package config

import (
	"encoding/hex"
	"strings"
	"testing"
	"time"
)

const validAuthRateLimitSecret = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"

func TestLoad(t *testing.T) {
	valid := "postgres://app:password@localhost:5433/finance?sslmode=disable"
	tests := []struct {
		name string
		addr string
		dsn  string
		ok   bool
	}{
		{"defaults", "", valid, true},
		{"container", "0.0.0.0:8080", valid, true},
		{"ipv6", "[::1]:8080", valid, true},
		{"missing port", "127.0.0.1", valid, false},
		{"bad port", "127.0.0.1:65536", valid, false},
		{"zero port", "127.0.0.1:0", valid, false},
		{"missing database URL", "", "", false},
		{"wrong scheme", "", "https://app:password@localhost/finance", false},
		{"missing database", "", "postgres://app:password@localhost/", false},
		{"missing user", "", "postgres://localhost/finance", false},
		{"malformed secret", "", "postgres://app:SECRET%xx@localhost/finance", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg, err := Load(func(key string) string {
				switch key {
				case "HTTP_ADDR":
					return tt.addr
				case "DATABASE_URL":
					return tt.dsn
				case "APP_ENV":
					return "development"
				case "TRUSTED_ORIGINS":
					return "http://127.0.0.1:3000, https://dev.finance-tracker.localhost"
				case "AUTH_RATE_LIMIT_HMAC_SECRET":
					return validAuthRateLimitSecret
				default:
					return ""
				}
			})
			if tt.ok {
				if err != nil {
					t.Fatal(err)
				}
				if cfg.ReadinessTimeout != time.Second || cfg.ShutdownTimeout != 10*time.Second {
					t.Fatal("unexpected timeout defaults")
				}
				if cfg.Environment != "development" || cfg.SecureCookies || len(cfg.TrustedOrigins) != 2 {
					t.Fatal("unexpected development security policy")
				}
				if tt.addr == "" && cfg.HTTPAddress != "127.0.0.1:8080" {
					t.Fatal("default listener must be loopback")
				}
			} else {
				if err == nil {
					t.Fatal("invalid configuration accepted")
				}
				if strings.Contains(err.Error(), "SECRET") || strings.Contains(err.Error(), "password") {
					t.Fatal("credentials leaked in configuration error")
				}
			}
		})
	}
}

func TestLoadMigration(t *testing.T) {
	values := map[string]string{
		"MIGRATION_DATABASE_URL": "postgres://migrator:VERY_SECRET@localhost:5433/finance?sslmode=disable",
		"DATABASE_RUNTIME_ROLE":  "finance_dev",
	}
	cfg, err := LoadMigration(func(key string) string { return values[key] })
	if err != nil {
		t.Fatal(err)
	}
	if cfg.RuntimeRole != "finance_dev" {
		t.Fatal("runtime role was not loaded")
	}

	for _, role := range []string{"", "FinanceDev", "finance-dev", "finance_dev; DROP ROLE postgres", strings.Repeat("a", 64)} {
		values["DATABASE_RUNTIME_ROLE"] = role
		_, err := LoadMigration(func(key string) string { return values[key] })
		if err == nil || strings.Contains(err.Error(), "VERY_SECRET") {
			t.Fatalf("unsafe runtime role %q was accepted or leaked credentials", role)
		}
	}

	values["DATABASE_RUNTIME_ROLE"] = "finance_dev"
	values["MIGRATION_DATABASE_URL"] = "postgres://migrator:VERY_SECRET%xx@localhost/finance"
	_, err = LoadMigration(func(key string) string { return values[key] })
	if err == nil || strings.Contains(err.Error(), "VERY_SECRET") {
		t.Fatal("invalid migration URL was accepted or leaked credentials")
	}
}

func TestLoadHTTPSOriginPolicy(t *testing.T) {
	values := map[string]string{
		"APP_ENV":                     "production",
		"DATABASE_URL":                "postgres://app:password@localhost:5433/finance?sslmode=disable",
		"TRUSTED_ORIGINS":             "https://finance-tracker.parinx.dev",
		"AUTH_RATE_LIMIT_HMAC_SECRET": validAuthRateLimitSecret,
	}
	cfg, err := Load(func(key string) string { return values[key] })
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Environment != "production" || !cfg.SecureCookies ||
		len(cfg.TrustedOrigins) != 1 || cfg.TrustedOrigins[0] != "https://finance-tracker.parinx.dev" {
		t.Fatalf("unexpected security policy: %#v", cfg)
	}

	for name, mutate := range map[string]func(){
		"missing environment": func() { values["APP_ENV"] = "" },
		"unknown environment": func() { values["APP_ENV"] = "staging" },
		"missing origin":      func() { values["TRUSTED_ORIGINS"] = "" },
		"HTTP production":     func() { values["TRUSTED_ORIGINS"] = "http://finance-tracker.parinx.dev" },
		"origin with path":    func() { values["TRUSTED_ORIGINS"] = "https://finance-tracker.parinx.dev/login" },
		"origin with secret":  func() { values["TRUSTED_ORIGINS"] = "https://user:VERY_SECRET@finance-tracker.parinx.dev" },
	} {
		t.Run(name, func(t *testing.T) {
			values["APP_ENV"] = "production"
			values["TRUSTED_ORIGINS"] = "https://finance-tracker.parinx.dev"
			mutate()
			_, err := Load(func(key string) string { return values[key] })
			if err == nil || strings.Contains(err.Error(), "VERY_SECRET") {
				t.Fatal("invalid origin policy was accepted or leaked input")
			}
		})
	}
}

func TestLoadAuthRateLimitHMACSecret(t *testing.T) {
	values := map[string]string{
		"APP_ENV":                     "development",
		"DATABASE_URL":                "postgres://app:password@localhost:5433/finance?sslmode=disable",
		"TRUSTED_ORIGINS":             "http://127.0.0.1:3000",
		"AUTH_RATE_LIMIT_HMAC_SECRET": validAuthRateLimitSecret,
	}
	cfg, err := Load(func(key string) string { return values[key] })
	if err != nil {
		t.Fatal(err)
	}
	if got := hex.EncodeToString(cfg.AuthRateLimitHMACSecret[:]); got != validAuthRateLimitSecret {
		t.Fatalf("decoded secret = %s", got)
	}

	for name, value := range map[string]string{
		"missing":   "",
		"short":     validAuthRateLimitSecret[:62],
		"long":      validAuthRateLimitSecret + "00",
		"uppercase": strings.ToUpper(validAuthRateLimitSecret),
		"non-hex":   strings.Repeat("z", 64),
	} {
		t.Run(name, func(t *testing.T) {
			values["AUTH_RATE_LIMIT_HMAC_SECRET"] = value
			_, err := Load(func(key string) string { return values[key] })
			if err == nil {
				t.Fatal("invalid HMAC secret was accepted")
			}
			if value != "" && strings.Contains(err.Error(), value) {
				t.Fatal("configuration error exposed HMAC secret")
			}
		})
	}
}

func TestLoadSignUpConfiguration(t *testing.T) {
	values := map[string]string{
		"APP_ENV":                     "development",
		"DATABASE_URL":                "postgres://app:password@localhost:5433/finance?sslmode=disable",
		"TRUSTED_ORIGINS":             "http://127.0.0.1:3000",
		"AUTH_RATE_LIMIT_HMAC_SECRET": validAuthRateLimitSecret,
	}
	load := func() (Config, error) {
		return Load(func(key string) string { return values[key] })
	}

	cfg, err := load()
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.SignUpEnabled || cfg.SignUpRateLimitAttempts != 5 || cfg.SignUpRateLimitWindow != time.Hour {
		t.Fatalf("unexpected Sign Up defaults: %#v", cfg)
	}
	if cfg.AccessMode != "live" {
		t.Fatalf("default access mode = %q; want live", cfg.AccessMode)
	}
	if cfg.TrustForwardedClientIP {
		t.Fatal("development must use RemoteAddr")
	}

	values["AUTH_SIGNUP_ENABLED"] = "false"
	values["AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS"] = "9"
	values["AUTH_SIGNUP_RATE_LIMIT_WINDOW"] = "45m"
	values["APP_ENV"] = "preview"
	values["TRUSTED_ORIGINS"] = "https://preview.example.com"
	cfg, err = load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.SignUpEnabled || cfg.SignUpRateLimitAttempts != 9 || cfg.SignUpRateLimitWindow != 45*time.Minute {
		t.Fatalf("unexpected Sign Up overrides: %#v", cfg)
	}
	if !cfg.TrustForwardedClientIP {
		t.Fatal("preview must trust the Caddy-overwritten client IP")
	}

	for name, invalid := range map[string]map[string]string{
		"enabled":  {"AUTH_SIGNUP_ENABLED": "yes"},
		"attempts": {"AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS": "0"},
		"window":   {"AUTH_SIGNUP_RATE_LIMIT_WINDOW": "not-a-duration"},
	} {
		t.Run(name, func(t *testing.T) {
			values["AUTH_SIGNUP_ENABLED"] = "true"
			values["AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS"] = "5"
			values["AUTH_SIGNUP_RATE_LIMIT_WINDOW"] = "1h"
			for key, value := range invalid {
				values[key] = value
			}
			if _, err := load(); err == nil {
				t.Fatal("invalid Sign Up configuration was accepted")
			}
		})
	}
}

func TestLoadAccessMode(t *testing.T) {
	values := map[string]string{
		"APP_ENV":                     "production",
		"DATABASE_URL":                "postgres://app:password@localhost:5433/finance?sslmode=disable",
		"TRUSTED_ORIGINS":             "https://finance-tracker.parinx.dev",
		"AUTH_RATE_LIMIT_HMAC_SECRET": validAuthRateLimitSecret,
		"AUTH_SIGNUP_ENABLED":         "true",
	}
	load := func() (Config, error) { return Load(func(key string) string { return values[key] }) }

	values["APP_ACCESS_MODE"] = "maintenance"
	cfg, err := load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.AccessMode != "maintenance" || cfg.SignUpEnabled {
		t.Fatalf("maintenance configuration = %#v", cfg)
	}

	values["APP_ACCESS_MODE"] = "live"
	cfg, err = load()
	if err != nil || cfg.AccessMode != "live" || !cfg.SignUpEnabled {
		t.Fatalf("live configuration = %#v, %v", cfg, err)
	}

	values["APP_ACCESS_MODE"] = "preview"
	if _, err := load(); err == nil {
		t.Fatal("invalid access mode was accepted")
	}
}

func TestLoadLoginConfiguration(t *testing.T) {
	values := map[string]string{
		"APP_ENV":                     "development",
		"DATABASE_URL":                "postgres://app:password@localhost:5433/finance?sslmode=disable",
		"TRUSTED_ORIGINS":             "http://127.0.0.1:3000",
		"AUTH_RATE_LIMIT_HMAC_SECRET": validAuthRateLimitSecret,
	}
	load := func() (Config, error) { return Load(func(key string) string { return values[key] }) }
	cfg, err := load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.LoginIPRateLimitAttempts != 20 || cfg.LoginIPRateLimitWindow != 15*time.Minute ||
		cfg.LoginAccountRateLimitAttempts != 5 || cfg.LoginAccountRateLimitWindow != 15*time.Minute ||
		cfg.LoginDelayBase != 250*time.Millisecond || cfg.LoginDelayMax != 2*time.Second {
		t.Fatalf("unexpected Login defaults: %#v", cfg)
	}

	overrides := map[string]string{
		"AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS":      "30",
		"AUTH_LOGIN_IP_RATE_LIMIT_WINDOW":        "20m",
		"AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS": "7",
		"AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW":   "25m",
		"AUTH_LOGIN_DELAY_BASE":                  "100ms",
		"AUTH_LOGIN_DELAY_MAX":                   "1500ms",
	}
	for key, value := range overrides {
		values[key] = value
	}
	cfg, err = load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.LoginIPRateLimitAttempts != 30 || cfg.LoginIPRateLimitWindow != 20*time.Minute ||
		cfg.LoginAccountRateLimitAttempts != 7 || cfg.LoginAccountRateLimitWindow != 25*time.Minute ||
		cfg.LoginDelayBase != 100*time.Millisecond || cfg.LoginDelayMax != 1500*time.Millisecond {
		t.Fatalf("unexpected Login overrides: %#v", cfg)
	}

	for name, invalid := range map[string]map[string]string{
		"IP attempts":      {"AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS": "0"},
		"IP window":        {"AUTH_LOGIN_IP_RATE_LIMIT_WINDOW": "invalid"},
		"account attempts": {"AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS": "-1"},
		"account window":   {"AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW": "0s"},
		"delay base":       {"AUTH_LOGIN_DELAY_BASE": "0s"},
		"delay max":        {"AUTH_LOGIN_DELAY_MAX": "50ms"},
	} {
		t.Run(name, func(t *testing.T) {
			for key, value := range overrides {
				values[key] = value
			}
			for key, value := range invalid {
				values[key] = value
			}
			if _, err := load(); err == nil {
				t.Fatal("invalid Login configuration was accepted")
			}
		})
	}
}

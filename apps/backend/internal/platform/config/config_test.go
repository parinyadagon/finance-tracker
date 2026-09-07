package config

import (
	"strings"
	"testing"
	"time"
)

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
				if key == "HTTP_ADDR" {
					return tt.addr
				}
				return tt.dsn
			})
			if tt.ok {
				if err != nil {
					t.Fatal(err)
				}
				if cfg.ReadinessTimeout != time.Second || cfg.ShutdownTimeout != 10*time.Second {
					t.Fatal("unexpected timeout defaults")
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

package config

import (
	"errors"
	"net"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Config contains runtime settings only; business configuration belongs to its module.
type Config struct {
	HTTPAddress      string
	DatabaseURL      string
	ReadinessTimeout time.Duration
	ShutdownTimeout  time.Duration
}

type MigrationConfig struct {
	DatabaseURL string
	RuntimeRole string
}

var postgresRolePattern = regexp.MustCompile(`^[a-z_][a-z0-9_]{0,62}$`)

func Load(getenv func(string) string) (Config, error) {
	cfg := Config{
		HTTPAddress:      getenv("HTTP_ADDR"),
		DatabaseURL:      getenv("DATABASE_URL"),
		ReadinessTimeout: time.Second,
		ShutdownTimeout:  10 * time.Second,
	}
	if cfg.HTTPAddress == "" {
		cfg.HTTPAddress = "127.0.0.1:8080"
	}
	host, port, err := net.SplitHostPort(cfg.HTTPAddress)
	if err != nil || (host != "" && host != "localhost" && net.ParseIP(host) == nil) {
		return Config{}, errors.New("HTTP_ADDR must contain an IP address or localhost and a port")
	}
	number, err := strconv.Atoi(port)
	if err != nil || number < 1 || number > 65535 {
		return Config{}, errors.New("HTTP_ADDR port must be between 1 and 65535")
	}
	if err := validateDatabaseURL(cfg.DatabaseURL, "DATABASE_URL"); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func LoadMigration(getenv func(string) string) (MigrationConfig, error) {
	cfg := MigrationConfig{
		DatabaseURL: getenv("MIGRATION_DATABASE_URL"),
		RuntimeRole: getenv("DATABASE_RUNTIME_ROLE"),
	}
	if err := validateDatabaseURL(cfg.DatabaseURL, "MIGRATION_DATABASE_URL"); err != nil {
		return MigrationConfig{}, err
	}
	if !postgresRolePattern.MatchString(cfg.RuntimeRole) {
		return MigrationConfig{}, errors.New("DATABASE_RUNTIME_ROLE must be a lowercase PostgreSQL role name")
	}
	return cfg, nil
}

func validateDatabaseURL(value, key string) error {
	parsed, err := url.Parse(value)
	if err != nil || parsed == nil || (parsed.Scheme != "postgres" && parsed.Scheme != "postgresql") ||
		parsed.Hostname() == "" || strings.Trim(parsed.Path, "/") == "" ||
		parsed.User == nil || parsed.User.Username() == "" || parsed.Fragment != "" {
		// Do not include the input or the URL parser error: either may contain credentials.
		return errors.New(key + " must be a PostgreSQL URL with host, user and database")
	}
	return nil
}

package config

import (
	"crypto/sha256"
	"encoding/hex"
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
	HTTPAddress             string
	DatabaseURL             string
	Environment             string
	SecureCookies           bool
	TrustedOrigins          []string
	AuthRateLimitHMACSecret [sha256.Size]byte
	ReadinessTimeout        time.Duration
	ShutdownTimeout         time.Duration
}

type MigrationConfig struct {
	DatabaseURL string
	RuntimeRole string
}

var postgresRolePattern = regexp.MustCompile(`^[a-z_][a-z0-9_]{0,62}$`)
var lowercaseHexSecretPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

func Load(getenv func(string) string) (Config, error) {
	cfg := Config{
		HTTPAddress:      getenv("HTTP_ADDR"),
		DatabaseURL:      getenv("DATABASE_URL"),
		Environment:      getenv("APP_ENV"),
		ReadinessTimeout: time.Second,
		ShutdownTimeout:  10 * time.Second,
	}
	switch cfg.Environment {
	case "development":
		cfg.SecureCookies = false
	case "preview", "production":
		cfg.SecureCookies = true
	default:
		return Config{}, errors.New("APP_ENV must be development, preview or production")
	}
	var err error
	cfg.TrustedOrigins, err = parseTrustedOrigins(getenv("TRUSTED_ORIGINS"), cfg.SecureCookies)
	if err != nil {
		return Config{}, err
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
	secret := getenv("AUTH_RATE_LIMIT_HMAC_SECRET")
	if !lowercaseHexSecretPattern.MatchString(secret) {
		return Config{}, errors.New("AUTH_RATE_LIMIT_HMAC_SECRET must contain exactly 64 lowercase hexadecimal characters")
	}
	decoded, err := hex.DecodeString(secret)
	if err != nil {
		return Config{}, errors.New("AUTH_RATE_LIMIT_HMAC_SECRET must contain exactly 64 lowercase hexadecimal characters")
	}
	copy(cfg.AuthRateLimitHMACSecret[:], decoded)
	return cfg, nil
}

func parseTrustedOrigins(raw string, requireHTTPS bool) ([]string, error) {
	seen := make(map[string]struct{})
	origins := make([]string, 0)
	for value := range strings.SplitSeq(raw, ",") {
		value = strings.TrimSpace(value)
		parsed, err := url.Parse(value)
		if err != nil || parsed == nil || parsed.Host == "" || parsed.User != nil ||
			(parsed.Scheme != "http" && parsed.Scheme != "https") ||
			(parsed.Path != "" && parsed.Path != "/") || parsed.RawQuery != "" || parsed.Fragment != "" ||
			(requireHTTPS && parsed.Scheme != "https") {
			return nil, errors.New("TRUSTED_ORIGINS must contain HTTP(S) origins without credentials, paths, queries or fragments; HTTPS is required outside development")
		}
		origin := parsed.Scheme + "://" + parsed.Host
		if _, ok := seen[origin]; ok {
			continue
		}
		seen[origin] = struct{}{}
		origins = append(origins, origin)
	}
	if len(origins) == 0 {
		return nil, errors.New("TRUSTED_ORIGINS must contain at least one origin")
	}
	return origins, nil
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

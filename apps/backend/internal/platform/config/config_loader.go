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
	HTTPAddress                   string
	DatabaseURL                   string
	Environment                   string
	AccessMode                    string
	SecureCookies                 bool
	TrustForwardedClientIP        bool
	TrustedOrigins                []string
	AuthRateLimitHMACSecret       [sha256.Size]byte
	SignUpEnabled                 bool
	SignUpRateLimitAttempts       int
	SignUpRateLimitWindow         time.Duration
	LoginIPRateLimitAttempts      int
	LoginIPRateLimitWindow        time.Duration
	LoginAccountRateLimitAttempts int
	LoginAccountRateLimitWindow   time.Duration
	LoginDelayBase                time.Duration
	LoginDelayMax                 time.Duration
	ReadinessTimeout              time.Duration
	ShutdownTimeout               time.Duration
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
		cfg.TrustForwardedClientIP = false
	case "preview", "production":
		cfg.SecureCookies = true
		cfg.TrustForwardedClientIP = true
	default:
		return Config{}, errors.New("APP_ENV must be development, preview or production")
	}
	cfg.AccessMode = getenv("APP_ACCESS_MODE")
	if cfg.AccessMode == "" {
		cfg.AccessMode = "live"
	}
	if cfg.AccessMode != "maintenance" && cfg.AccessMode != "live" {
		return Config{}, errors.New("APP_ACCESS_MODE must be maintenance or live")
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
	if cfg.SignUpEnabled, err = parseBoolWithDefault(getenv("AUTH_SIGNUP_ENABLED"), true); err != nil {
		return Config{}, errors.New("AUTH_SIGNUP_ENABLED must be true or false")
	}
	if cfg.AccessMode == "maintenance" {
		cfg.SignUpEnabled = false
	}
	if cfg.SignUpRateLimitAttempts, err = parsePositiveIntWithDefault(
		getenv("AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS"), 5,
	); err != nil {
		return Config{}, errors.New("AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS must be a positive integer")
	}
	if cfg.SignUpRateLimitWindow, err = parsePositiveDurationWithDefault(
		getenv("AUTH_SIGNUP_RATE_LIMIT_WINDOW"), time.Hour,
	); err != nil {
		return Config{}, errors.New("AUTH_SIGNUP_RATE_LIMIT_WINDOW must be a positive duration")
	}
	if cfg.LoginIPRateLimitAttempts, err = parsePositiveIntWithDefault(
		getenv("AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS"), 20,
	); err != nil {
		return Config{}, errors.New("AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS must be a positive integer")
	}
	if cfg.LoginIPRateLimitWindow, err = parsePositiveDurationWithDefault(
		getenv("AUTH_LOGIN_IP_RATE_LIMIT_WINDOW"), 15*time.Minute,
	); err != nil {
		return Config{}, errors.New("AUTH_LOGIN_IP_RATE_LIMIT_WINDOW must be a positive duration")
	}
	if cfg.LoginAccountRateLimitAttempts, err = parsePositiveIntWithDefault(
		getenv("AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS"), 5,
	); err != nil {
		return Config{}, errors.New("AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS must be a positive integer")
	}
	if cfg.LoginAccountRateLimitWindow, err = parsePositiveDurationWithDefault(
		getenv("AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW"), 15*time.Minute,
	); err != nil {
		return Config{}, errors.New("AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW must be a positive duration")
	}
	if cfg.LoginDelayBase, err = parsePositiveDurationWithDefault(
		getenv("AUTH_LOGIN_DELAY_BASE"), 250*time.Millisecond,
	); err != nil {
		return Config{}, errors.New("AUTH_LOGIN_DELAY_BASE must be a positive duration")
	}
	if cfg.LoginDelayMax, err = parsePositiveDurationWithDefault(
		getenv("AUTH_LOGIN_DELAY_MAX"), 2*time.Second,
	); err != nil || cfg.LoginDelayMax < cfg.LoginDelayBase {
		return Config{}, errors.New("AUTH_LOGIN_DELAY_MAX must be a positive duration greater than or equal to AUTH_LOGIN_DELAY_BASE")
	}
	return cfg, nil
}

func parseBoolWithDefault(value string, fallback bool) (bool, error) {
	if value == "" {
		return fallback, nil
	}
	switch value {
	case "true":
		return true, nil
	case "false":
		return false, nil
	default:
		return false, errors.New("invalid boolean")
	}
}

func parsePositiveIntWithDefault(value string, fallback int) (int, error) {
	if value == "" {
		return fallback, nil
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed <= 0 {
		return 0, errors.New("invalid positive integer")
	}
	return parsed, nil
}

func parsePositiveDurationWithDefault(value string, fallback time.Duration) (time.Duration, error) {
	if value == "" {
		return fallback, nil
	}
	parsed, err := time.ParseDuration(value)
	if err != nil || parsed <= 0 {
		return 0, errors.New("invalid positive duration")
	}
	return parsed, nil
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

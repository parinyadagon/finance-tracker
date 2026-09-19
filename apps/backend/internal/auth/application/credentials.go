package application

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
	"golang.org/x/text/unicode/norm"
)

var (
	ErrInvalidUsername     = errors.New("invalid username")
	ErrInvalidEmail        = errors.New("invalid email")
	ErrInvalidPassword     = errors.New("invalid password")
	ErrCredentialRandom    = errors.New("credential random generation failed")
	ErrInvalidHasher       = errors.New("invalid password hasher configuration")
	ErrInvalidPasswordHash = errors.New("invalid password hash")
)

var usernamePattern = regexp.MustCompile(`^[a-z][a-z0-9_]{2,29}$`)

func NormalizeUsername(raw string) (string, error) {
	username := strings.ToLower(raw)
	if !usernamePattern.MatchString(username) {
		return "", ErrInvalidUsername
	}
	if reservedUsername(username) {
		return "", ErrInvalidUsername
	}
	return username, nil
}

func reservedUsername(username string) bool {
	switch username {
	case "admin", "root", "support", "api":
		return true
	default:
		return false
	}
}

type NormalizedEmail struct {
	Value         string
	ComparisonKey string
}

func NormalizeEmail(raw string) (NormalizedEmail, error) {
	email := norm.NFC.String(strings.TrimSpace(raw))
	if email == "" {
		return NormalizedEmail{}, ErrInvalidEmail
	}
	address, err := mail.ParseAddress(email)
	if err != nil || address.Address != email {
		return NormalizedEmail{}, ErrInvalidEmail
	}
	return NormalizedEmail{
		Value:         email,
		ComparisonKey: strings.ToLower(email),
	}, nil
}

func ValidatePassword(password string) error {
	if !utf8.ValidString(password) {
		return ErrInvalidPassword
	}
	length := utf8.RuneCountInString(password)
	if length < 12 || length > 128 {
		return ErrInvalidPassword
	}
	return nil
}

type PasswordHasher interface {
	Hash(context.Context, string) (string, error)
}

type PasswordVerifier interface {
	Verify(context.Context, string, string) (bool, error)
}

type Argon2PasswordHasher struct {
	slots  chan struct{}
	derive func([]byte, []byte, uint32, uint32, uint8, uint32) []byte
}

func NewArgon2PasswordHasher(maxConcurrent int) (*Argon2PasswordHasher, error) {
	if maxConcurrent <= 0 {
		return nil, ErrInvalidHasher
	}
	return &Argon2PasswordHasher{
		slots:  make(chan struct{}, maxConcurrent),
		derive: argon2.IDKey,
	}, nil
}

func (h *Argon2PasswordHasher) Hash(ctx context.Context, password string) (string, error) {
	if err := ValidatePassword(password); err != nil {
		return "", err
	}
	select {
	case h.slots <- struct{}{}:
		defer func() { <-h.slots }()
	case <-ctx.Done():
		return "", ctx.Err()
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", ErrCredentialRandom
	}
	derived := h.derive([]byte(password), salt, 3, 64*1024, 2, 32)
	return fmt.Sprintf("$argon2id$v=%d$m=65536,t=3,p=2$%s$%s",
		argon2.Version,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(derived),
	), nil
}

func (h *Argon2PasswordHasher) Verify(ctx context.Context, password, encoded string) (bool, error) {
	salt, expected, err := parseArgon2ID(encoded)
	if err != nil {
		return false, err
	}
	select {
	case h.slots <- struct{}{}:
		defer func() { <-h.slots }()
	case <-ctx.Done():
		return false, ctx.Err()
	}
	actual := h.derive([]byte(password), salt, 3, 64*1024, 2, 32)
	return subtle.ConstantTimeCompare(actual, expected) == 1, nil
}

func parseArgon2ID(encoded string) ([]byte, []byte, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" || parts[2] != "v=19" ||
		parts[3] != "m=65536,t=3,p=2" {
		return nil, nil, ErrInvalidPasswordHash
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) != 16 {
		return nil, nil, ErrInvalidPasswordHash
	}
	hash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(hash) != 32 {
		return nil, nil, ErrInvalidPasswordHash
	}
	return salt, hash, nil
}

func GenerateSessionToken() (string, TokenHash, error) {
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return "", TokenHash{}, ErrCredentialRandom
	}
	raw := base64.RawURLEncoding.EncodeToString(secret)
	return raw, HashSessionToken(raw), nil
}

func HashSessionToken(raw string) TokenHash {
	return sha256.Sum256([]byte(raw))
}

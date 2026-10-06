package password

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"strings"

	"finance-tracker/apps/api/internal/auth/application"

	"golang.org/x/crypto/argon2"
)

var _ application.PasswordHasher = (*Argon2PasswordHasher)(nil)
var _ application.PasswordVerifier = (*Argon2PasswordHasher)(nil)

type Argon2PasswordHasher struct {
	slots  chan struct{}
	derive func([]byte, []byte, uint32, uint32, uint8, uint32) []byte
}

func NewArgon2PasswordHasher(maxConcurrent int) (*Argon2PasswordHasher, error) {
	if maxConcurrent <= 0 {
		return nil, application.ErrInvalidHasher
	}
	return &Argon2PasswordHasher{
		slots:  make(chan struct{}, maxConcurrent),
		derive: argon2.IDKey,
	}, nil
}

func (h *Argon2PasswordHasher) Hash(ctx context.Context, password string) (string, error) {
	if err := application.ValidatePassword(password); err != nil {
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
		return "", application.ErrCredentialRandom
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
		return nil, nil, application.ErrInvalidPasswordHash
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) != 16 {
		return nil, nil, application.ErrInvalidPasswordHash
	}
	hash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(hash) != 32 {
		return nil, nil, application.ErrInvalidPasswordHash
	}
	return salt, hash, nil
}

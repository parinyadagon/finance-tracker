package application

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
)

type TokenHash [sha256.Size]byte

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

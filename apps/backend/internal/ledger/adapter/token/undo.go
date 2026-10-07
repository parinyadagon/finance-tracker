package token

import (
	"crypto/rand"
	"encoding/base64"
)

type UndoGenerator struct{}

func (UndoGenerator) NewUndoToken() (string, error) {
	var bytes [32]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(bytes[:]), nil
}

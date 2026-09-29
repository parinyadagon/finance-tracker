package idempotency

import (
	"context"
	"regexp"
)

var keyPattern = regexp.MustCompile(`^[A-Za-z0-9._~:-]{16,128}$`)

func ValidKey(key string) bool { return keyPattern.MatchString(key) }

// Request identifies a technical claim; callers hash their canonical payload.
type Request struct {
	UserID    string
	Operation string
	Key       string
	Hash      [32]byte
}

type Record struct {
	Hash       [32]byte
	ResourceID string
	Metadata   []byte
}

// Store is bound to the caller's database transaction.
type Store interface {
	Claim(context.Context, Request) (bool, error)
	Read(context.Context, Request) (Record, error)
	Complete(context.Context, Request, Record) error
}

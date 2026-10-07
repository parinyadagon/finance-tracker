package application

import "context"

type PasswordHasher interface {
	Hash(context.Context, string) (string, error)
}

type PasswordVerifier interface {
	Verify(context.Context, string, string) (bool, error)
}

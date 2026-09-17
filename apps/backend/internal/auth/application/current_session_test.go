package application

import (
	"context"
	"encoding/hex"
	"errors"
	"testing"
)

type sessionRepositoryFunc func(context.Context, TokenHash) (CurrentSession, error)

func (f sessionRepositoryFunc) Current(ctx context.Context, tokenHash TokenHash) (CurrentSession, error) {
	return f(ctx, tokenHash)
}

func TestCurrentSessionHashesRawTokenBeforeLookup(t *testing.T) {
	service := NewCurrentSessionService(sessionRepositoryFunc(func(_ context.Context, tokenHash TokenHash) (CurrentSession, error) {
		if got := hex.EncodeToString(tokenHash[:]); got != "c101e911469c969171040b50d70543313cf968fdef5bacc780776f8fb399ab36" {
			t.Fatalf("unexpected token hash: %s", got)
		}
		return CurrentSession{Username: "alice", Email: "Alice@example.com"}, nil
	}))

	got, err := service.Lookup(context.Background(), "session-token")
	if err != nil {
		t.Fatal(err)
	}
	if got.Username != "alice" || got.Email != "Alice@example.com" {
		t.Fatalf("unexpected current session: %#v", got)
	}
}

func TestCurrentSessionKeepsUnauthenticatedSeparateFromFailures(t *testing.T) {
	repositoryFailure := errors.New("database unavailable")
	tests := []struct {
		name      string
		rawToken  string
		repoError error
		wantError error
		wantCalls int
	}{
		{name: "empty token", wantError: ErrUnauthenticated},
		{name: "unknown token", rawToken: "unknown", repoError: ErrUnauthenticated, wantError: ErrUnauthenticated, wantCalls: 1},
		{name: "repository failure", rawToken: "known", repoError: repositoryFailure, wantError: repositoryFailure, wantCalls: 1},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			calls := 0
			service := NewCurrentSessionService(sessionRepositoryFunc(func(context.Context, TokenHash) (CurrentSession, error) {
				calls++
				return CurrentSession{}, tt.repoError
			}))
			_, err := service.Lookup(context.Background(), tt.rawToken)
			if !errors.Is(err, tt.wantError) || calls != tt.wantCalls {
				t.Fatalf("Lookup error/calls = %v/%d; want %v/%d", err, calls, tt.wantError, tt.wantCalls)
			}
			if tt.wantError == repositoryFailure && errors.Is(err, ErrUnauthenticated) {
				t.Fatal("repository failure was converted to unauthenticated")
			}
		})
	}
}

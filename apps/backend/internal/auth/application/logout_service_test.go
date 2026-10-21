package application

import (
	"context"
	"errors"
	"testing"
)

type logoutStoreStub struct {
	tokenHash TokenHash
	requestID string
	revoked   bool
	err       error
}

func (s *logoutStoreStub) Revoke(_ context.Context, tokenHash TokenHash, requestID string) (bool, error) {
	s.tokenHash = tokenHash
	s.requestID = requestID
	return s.revoked, s.err
}

func TestLogoutPassesOnlyHashedTokenToStore(t *testing.T) {
	store := &logoutStoreStub{revoked: true}
	service := NewLogoutService(store)
	wantHash := HashSessionToken("raw-session-token")
	result, err := service.Logout(context.Background(), LogoutCommand{
		SessionTokenHash: wantHash,
		RequestID:        "request-1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Revoked || store.tokenHash != wantHash || store.requestID != "request-1" {
		t.Fatalf("unexpected Logout result/store: %#v %#v", result, store)
	}
}

func TestLogoutReturnsStoreFailure(t *testing.T) {
	want := errors.New("store unavailable")
	service := NewLogoutService(&logoutStoreStub{err: want})
	if _, err := service.Logout(context.Background(), LogoutCommand{}); !errors.Is(err, want) {
		t.Fatalf("Logout error = %v; want store failure", err)
	}
}

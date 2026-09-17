package application

import (
	"context"
	"encoding/hex"
	"errors"
	"testing"
	"time"
)

type recordingRateLimitStore struct {
	requests      []RateLimitReservationRequest
	reserveResult RateLimitDecision
	reserveError  error
	completedID   RateLimitReservationID
	completedWith RateLimitOutcome
	completeError error
}

func (s *recordingRateLimitStore) Reserve(_ context.Context, request RateLimitReservationRequest) (RateLimitDecision, error) {
	s.requests = append(s.requests, request)
	return s.reserveResult, s.reserveError
}

func (s *recordingRateLimitStore) Complete(_ context.Context, id RateLimitReservationID, outcome RateLimitOutcome) error {
	s.completedID = id
	s.completedWith = outcome
	return s.completeError
}

func TestRateLimitGuardHashesCanonicalKeyWithScopeSeparation(t *testing.T) {
	secretBytes, err := hex.DecodeString("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")
	if err != nil {
		t.Fatal(err)
	}
	var secret RateLimitHMACSecret
	copy(secret[:], secretBytes)
	policy, err := NewRateLimitPolicy(5, time.Minute)
	if err != nil {
		t.Fatal(err)
	}

	store := &recordingRateLimitStore{reserveResult: RateLimitDecision{ReservationID: "reservation-1"}}
	guard := NewRateLimitGuard(store, secret)
	decision, err := guard.Reserve(context.Background(), RateLimitLoginAccount, "alice@example.com", "request-1", policy)
	if err != nil {
		t.Fatal(err)
	}
	if decision.ReservationID != "reservation-1" || decision.Limited {
		t.Fatalf("unexpected decision: %#v", decision)
	}
	if len(store.requests) != 1 {
		t.Fatalf("Reserve calls = %d; want 1", len(store.requests))
	}
	request := store.requests[0]
	if got := hex.EncodeToString(request.KeyHash[:]); got != "2b885b02be7ec6f2a29b0bcb04119cbd903f4106b00711f87fd694f6ad96cac8" {
		t.Fatalf("key hash = %s; want known HMAC vector", got)
	}
	if request.Scope != RateLimitLoginAccount || request.RequestID != "request-1" || request.Limit != 5 || request.Window != time.Minute {
		t.Fatalf("unexpected reservation request: %#v", request)
	}
	if request.CountSuccess {
		t.Fatal("successful login must not consume the login account bucket")
	}

	_, err = guard.Reserve(context.Background(), RateLimitSignupIP, "alice@example.com", "request-2", policy)
	if err != nil {
		t.Fatal(err)
	}
	if len(store.requests) != 2 || store.requests[1].KeyHash == request.KeyHash {
		t.Fatal("different scopes must use separate HMAC namespaces")
	}
	if !store.requests[1].CountSuccess {
		t.Fatal("successful signup must consume the signup IP bucket")
	}
}

func TestRateLimitGuardRejectsInvalidInputBeforeStore(t *testing.T) {
	policy, err := NewRateLimitPolicy(1, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	store := &recordingRateLimitStore{}
	guard := NewRateLimitGuard(store, RateLimitHMACSecret{})

	tests := []struct {
		name      string
		scope     RateLimitScope
		key       string
		requestID string
		policy    RateLimitPolicy
	}{
		{name: "unknown scope", scope: "password_reset", key: "key", requestID: "request", policy: policy},
		{name: "empty key", scope: RateLimitLoginIP, requestID: "request", policy: policy},
		{name: "blank key", scope: RateLimitLoginIP, key: "  ", requestID: "request", policy: policy},
		{name: "empty request ID", scope: RateLimitLoginIP, key: "key", policy: policy},
		{name: "blank request ID", scope: RateLimitLoginIP, key: "key", requestID: "  ", policy: policy},
		{name: "zero policy", scope: RateLimitLoginIP, key: "key", requestID: "request"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := guard.Reserve(context.Background(), tt.scope, tt.key, tt.requestID, tt.policy); !errors.Is(err, ErrInvalidRateLimitInput) {
				t.Fatalf("Reserve error = %v; want invalid input", err)
			}
		})
	}
	if len(store.requests) != 0 {
		t.Fatalf("invalid requests reached store: %d", len(store.requests))
	}

	for _, tt := range []struct {
		limit  int
		window time.Duration
	}{
		{limit: 0, window: time.Second},
		{limit: -1, window: time.Second},
		{limit: 1, window: 0},
		{limit: 1, window: -time.Second},
	} {
		if _, err := NewRateLimitPolicy(tt.limit, tt.window); !errors.Is(err, ErrInvalidRateLimitInput) {
			t.Fatalf("NewRateLimitPolicy(%d, %s) error = %v; want invalid input", tt.limit, tt.window, err)
		}
	}
}

func TestRateLimitGuardKeepsLimitedSeparateFromStoreFailure(t *testing.T) {
	policy, err := NewRateLimitPolicy(2, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	storeFailure := errors.New("database unavailable")

	limitedStore := &recordingRateLimitStore{reserveResult: RateLimitDecision{Limited: true, RetryAfter: 9 * time.Second}}
	decision, err := NewRateLimitGuard(limitedStore, RateLimitHMACSecret{}).Reserve(
		context.Background(), RateLimitLoginIP, "127.0.0.1", "request-1", policy,
	)
	if err != nil || !decision.Limited || decision.RetryAfter != 9*time.Second {
		t.Fatalf("limited decision/error = %#v/%v", decision, err)
	}

	failingStore := &recordingRateLimitStore{reserveError: storeFailure}
	decision, err = NewRateLimitGuard(failingStore, RateLimitHMACSecret{}).Reserve(
		context.Background(), RateLimitLoginIP, "127.0.0.1", "request-2", policy,
	)
	if !errors.Is(err, storeFailure) || decision.Limited {
		t.Fatalf("failure decision/error = %#v/%v", decision, err)
	}
}

func TestRateLimitGuardCompletesOnlyValidReservations(t *testing.T) {
	storeFailure := errors.New("database unavailable")
	store := &recordingRateLimitStore{}
	guard := NewRateLimitGuard(store, RateLimitHMACSecret{})

	if err := guard.Complete(context.Background(), "reservation-1", RateLimitFailure); err != nil {
		t.Fatal(err)
	}
	if store.completedID != "reservation-1" || store.completedWith != RateLimitFailure {
		t.Fatalf("unexpected completion: %q/%q", store.completedID, store.completedWith)
	}

	for _, tt := range []struct {
		id      RateLimitReservationID
		outcome RateLimitOutcome
	}{
		{outcome: RateLimitFailure},
		{id: "   ", outcome: RateLimitFailure},
		{id: "reservation-2", outcome: "pending"},
	} {
		if err := guard.Complete(context.Background(), tt.id, tt.outcome); !errors.Is(err, ErrInvalidRateLimitInput) {
			t.Fatalf("Complete(%q, %q) error = %v; want invalid input", tt.id, tt.outcome, err)
		}
	}

	store.completeError = storeFailure
	if err := guard.Complete(context.Background(), "reservation-3", RateLimitSuccess); !errors.Is(err, storeFailure) {
		t.Fatalf("Complete error = %v; want store failure", err)
	}
}

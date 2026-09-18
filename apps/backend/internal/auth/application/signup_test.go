package application

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

type recordingSignUpRateLimiter struct {
	decision RateLimitDecision
	err      error
	calls    []string
	scope    RateLimitScope
	key      string
	request  string
	policy   RateLimitPolicy
}

func (r *recordingSignUpRateLimiter) Reserve(
	_ context.Context,
	scope RateLimitScope,
	key string,
	requestID string,
	policy RateLimitPolicy,
) (RateLimitDecision, error) {
	r.calls = append(r.calls, "reserve")
	r.scope, r.key, r.request, r.policy = scope, key, requestID, policy
	return r.decision, r.err
}

type recordingRegistrationStore struct {
	calls        []string
	registration SignupRegistration
	registered   RegisteredUser
	registerErr  error
	failure      SignupFailure
	failureErr   error
	rateLimited  SignUpRateLimited
	rateLimitErr error
}

func (s *recordingRegistrationStore) Register(_ context.Context, registration SignupRegistration) (RegisteredUser, error) {
	s.calls = append(s.calls, "register")
	s.registration = registration
	return s.registered, s.registerErr
}

func (s *recordingRegistrationStore) RecordFailure(_ context.Context, failure SignupFailure) error {
	s.calls = append(s.calls, "failure")
	s.failure = failure
	return s.failureErr
}

func (s *recordingRegistrationStore) RecordRateLimited(_ context.Context, event SignUpRateLimited) error {
	s.calls = append(s.calls, "rate_limited")
	s.rateLimited = event
	return s.rateLimitErr
}

func TestSignUpServiceRegistersNormalizedCredentialsAfterRateLimitReservation(t *testing.T) {
	policy, err := NewRateLimitPolicy(5, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	limiter := &recordingSignUpRateLimiter{
		decision: RateLimitDecision{ReservationID: "reservation-1"},
	}
	store := &recordingRegistrationStore{registered: RegisteredUser{UserID: "user-1"}}
	service := NewSignUpService(true, limiter, store, policy)

	result, err := service.SignUp(context.Background(), SignUpCommand{
		Username:  "Alice_01",
		Email:     "  Use\u0301r+Budget@Example.COM  ",
		Password:  "  รหัสผ่านที่ยาวพอ  ",
		ClientIP:  "203.0.113.10",
		RequestID: "request-1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !service.Availability() {
		t.Fatal("enabled service reported unavailable")
	}
	if limiter.scope != RateLimitSignupIP || limiter.key != "203.0.113.10" ||
		limiter.request != "request-1" || limiter.policy.limit != 5 || limiter.policy.window != time.Hour {
		t.Fatalf("unexpected rate-limit call: %#v", limiter)
	}
	registration := store.registration
	if registration.Username != "alice_01" || registration.Email != "Usér+Budget@Example.COM" ||
		registration.EmailComparisonKey != "usér+budget@example.com" ||
		registration.RateLimitReservationID != "reservation-1" || registration.RequestID != "request-1" {
		t.Fatalf("unexpected registration: %#v", registration)
	}
	if registration.PasswordHash == "" || strings.Contains(registration.PasswordHash, "รหัสผ่านที่ยาวพอ") {
		t.Fatal("registration did not contain a safe password hash")
	}
	if result.UserID != "user-1" || result.Username != "alice_01" ||
		result.Email != "Usér+Budget@Example.COM" || result.SessionToken == "" {
		t.Fatalf("unexpected Sign Up result: %#v", result)
	}
	if registration.SessionTokenHash != HashSessionToken(result.SessionToken) {
		t.Fatal("raw session token did not match the persisted hash")
	}
	if len(limiter.calls) != 1 || len(store.calls) != 1 || store.calls[0] != "register" {
		t.Fatalf("unexpected port calls: limiter=%v store=%v", limiter.calls, store.calls)
	}
}

func TestSignUpServiceStopsDisabledAndRateLimitedRequestsBeforeRegistration(t *testing.T) {
	policy, err := NewRateLimitPolicy(5, time.Hour)
	if err != nil {
		t.Fatal(err)
	}

	disabledLimiter := &recordingSignUpRateLimiter{}
	disabledStore := &recordingRegistrationStore{}
	disabled := NewSignUpService(false, disabledLimiter, disabledStore, policy)
	_, err = disabled.SignUp(context.Background(), SignUpCommand{
		Username: "alice", Email: "alice@example.com", Password: "password1234",
		ClientIP: "203.0.113.10", RequestID: "request-disabled",
	})
	if !errors.Is(err, ErrSignUpDisabled) || len(disabledLimiter.calls) != 0 || len(disabledStore.calls) != 0 {
		t.Fatalf("disabled result/calls = %v/%v/%v", err, disabledLimiter.calls, disabledStore.calls)
	}

	limitedLimiter := &recordingSignUpRateLimiter{decision: RateLimitDecision{
		Limited: true, RetryAfter: 17 * time.Second,
	}}
	limitedStore := &recordingRegistrationStore{}
	limited := NewSignUpService(true, limitedLimiter, limitedStore, policy)
	_, err = limited.SignUp(context.Background(), SignUpCommand{
		Username: "alice", Email: "alice@example.com", Password: "password1234",
		ClientIP: "203.0.113.10", RequestID: "request-limited",
	})
	var rateLimited *RateLimitedError
	if !errors.As(err, &rateLimited) || rateLimited.RetryAfter != 17*time.Second {
		t.Fatalf("limited error = %#v; want RetryAfter 17s", err)
	}
	if len(limitedStore.calls) != 1 || limitedStore.calls[0] != "rate_limited" ||
		limitedStore.rateLimited.RequestID != "request-limited" {
		t.Fatalf("limited persistence calls/event = %v/%#v", limitedStore.calls, limitedStore.rateLimited)
	}
}

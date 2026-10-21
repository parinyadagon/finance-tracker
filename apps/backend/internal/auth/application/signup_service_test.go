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

type recordingPasswordHasher struct {
	hash  string
	err   error
	calls []string
}

func (h *recordingPasswordHasher) Hash(_ context.Context, password string) (string, error) {
	h.calls = append(h.calls, password)
	return h.hash, h.err
}

func testPasswordHasher() *recordingPasswordHasher {
	return &recordingPasswordHasher{hash: "$argon2id$v=19$m=65536,t=3,p=2$test$test"}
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
	store := &recordingRegistrationStore{registered: RegisteredUser{UserID: "user-1", ExpiresAt: time.Date(2030, 1, 2, 3, 4, 5, 123000000, time.UTC)}}
	passwords := testPasswordHasher()
	service := NewSignUpService(true, limiter, store, passwords, policy)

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
	if registration.PasswordHash != passwords.hash || strings.Contains(registration.PasswordHash, "รหัสผ่านที่ยาวพอ") ||
		len(passwords.calls) != 1 || passwords.calls[0] != "  รหัสผ่านที่ยาวพอ  " {
		t.Fatal("registration did not contain a safe password hash")
	}
	if result.UserID != "user-1" || result.Username != "alice_01" ||
		result.Email != "Usér+Budget@Example.COM" || result.SessionToken == "" {
		t.Fatalf("unexpected Sign Up result: %#v", result)
	}
	if !result.ExpiresAt.Equal(store.registered.ExpiresAt) {
		t.Fatal("signup did not return persisted expiry")
	}
	if registration.SessionTokenHash != HashSessionToken(result.SessionToken) {
		t.Fatal("raw session token did not match the persisted hash")
	}
	if len(limiter.calls) != 1 || len(store.calls) != 1 || store.calls[0] != "register" {
		t.Fatalf("unexpected port calls: limiter=%v store=%v", limiter.calls, store.calls)
	}
}

func TestSignUpDoesNotReturnTokenOrExpiryWhenRegistrationCommitFails(t *testing.T) {
	want := errors.New("registration commit failed")
	policy, err := NewRateLimitPolicy(5, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	store := &recordingRegistrationStore{
		registered:  RegisteredUser{UserID: "uncommitted-user", ExpiresAt: time.Now().Add(SessionAbsoluteLifetime)},
		registerErr: want,
	}
	limiter := &recordingSignUpRateLimiter{decision: RateLimitDecision{ReservationID: "reservation-1"}}
	result, err := NewSignUpService(true, limiter, store, testPasswordHasher(), policy).SignUp(
		context.Background(), SignUpCommand{Username: "alice", Email: "alice@example.com", Password: "password1234", RequestID: "failed-commit"})
	if !errors.Is(err, want) || result != (SignUpResult{}) || len(store.calls) != 2 || store.calls[1] != "failure" {
		t.Fatalf("failed commit returned result/error/calls = %#v/%v/%#v", result, err, store.calls)
	}
}

func TestSignUpServiceStopsDisabledAndRateLimitedRequestsBeforeRegistration(t *testing.T) {
	policy, err := NewRateLimitPolicy(5, time.Hour)
	if err != nil {
		t.Fatal(err)
	}

	disabledLimiter := &recordingSignUpRateLimiter{}
	disabledStore := &recordingRegistrationStore{}
	disabledPasswords := testPasswordHasher()
	disabled := NewSignUpService(false, disabledLimiter, disabledStore, disabledPasswords, policy)
	_, err = disabled.SignUp(context.Background(), SignUpCommand{
		Username: "alice", Email: "alice@example.com", Password: "password1234",
		ClientIP: "203.0.113.10", RequestID: "request-disabled",
	})
	if !errors.Is(err, ErrSignUpDisabled) || len(disabledLimiter.calls) != 0 || len(disabledStore.calls) != 0 ||
		len(disabledPasswords.calls) != 0 {
		t.Fatalf("disabled result/calls = %v/%v/%v", err, disabledLimiter.calls, disabledStore.calls)
	}

	limitedLimiter := &recordingSignUpRateLimiter{decision: RateLimitDecision{
		Limited: true, RetryAfter: 17 * time.Second,
	}}
	limitedStore := &recordingRegistrationStore{}
	limitedPasswords := testPasswordHasher()
	limited := NewSignUpService(true, limitedLimiter, limitedStore, limitedPasswords, policy)
	_, err = limited.SignUp(context.Background(), SignUpCommand{
		Username: "alice", Email: "alice@example.com", Password: "password1234",
		ClientIP: "203.0.113.10", RequestID: "request-limited",
	})
	var rateLimited *SignUpRateLimitedError
	if !errors.As(err, &rateLimited) || rateLimited.RetryAfter != 17*time.Second {
		t.Fatalf("limited error = %#v; want RetryAfter 17s", err)
	}
	if len(limitedStore.calls) != 1 || limitedStore.calls[0] != "rate_limited" ||
		limitedStore.rateLimited.RequestID != "request-limited" {
		t.Fatalf("limited persistence calls/event = %v/%#v", limitedStore.calls, limitedStore.rateLimited)
	}
}

func TestSignUpServiceRecordsValidationAndDuplicateFailures(t *testing.T) {
	policy, err := NewRateLimitPolicy(5, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	assertCode := func(t *testing.T, validation *ValidationError, field, code string) {
		t.Helper()
		codes := validation.FieldErrors[field]
		if len(codes) != 1 || codes[0] != code {
			t.Fatalf("%s errors = %v; want [%s]", field, codes, code)
		}
	}

	invalidStore := &recordingRegistrationStore{}
	invalid := NewSignUpService(true, &recordingSignUpRateLimiter{
		decision: RateLimitDecision{ReservationID: "reservation-invalid"},
	}, invalidStore, testPasswordHasher(), policy)
	_, err = invalid.SignUp(context.Background(), SignUpCommand{
		Username: "x", Email: "not-an-email", Password: "short",
		ClientIP: "203.0.113.10", RequestID: "request-invalid",
	})
	var validation *ValidationError
	if !errors.As(err, &validation) {
		t.Fatalf("invalid input error = %v; want ValidationError", err)
	}
	assertCode(t, validation, "username", "invalid")
	assertCode(t, validation, "email", "invalid")
	assertCode(t, validation, "password", "invalid")
	if len(invalidStore.calls) != 1 || invalidStore.calls[0] != "failure" ||
		invalidStore.failure.RateLimitReservationID != "reservation-invalid" ||
		invalidStore.failure.RequestID != "request-invalid" {
		t.Fatalf("invalid failure record = %v/%#v", invalidStore.calls, invalidStore.failure)
	}

	hashFailure := errors.New("hash capacity unavailable")
	hashStore := &recordingRegistrationStore{}
	hashService := NewSignUpService(true, &recordingSignUpRateLimiter{
		decision: RateLimitDecision{ReservationID: "reservation-hash"},
	}, hashStore, &recordingPasswordHasher{err: hashFailure}, policy)
	_, err = hashService.SignUp(context.Background(), SignUpCommand{
		Username: "alice", Email: "alice@example.com", Password: "password1234",
		ClientIP: "203.0.113.10", RequestID: "request-hash",
	})
	if !errors.Is(err, hashFailure) || len(hashStore.calls) != 1 || hashStore.calls[0] != "failure" ||
		hashStore.failure.RateLimitReservationID != "reservation-hash" {
		t.Fatalf("hash failure result/record = %v/%v/%#v", err, hashStore.calls, hashStore.failure)
	}

	for _, duplicate := range []struct {
		name  string
		err   error
		field string
	}{
		{name: "username", err: ErrDuplicateUsername, field: "username"},
		{name: "email", err: ErrDuplicateEmail, field: "email"},
	} {
		t.Run(duplicate.name, func(t *testing.T) {
			store := &recordingRegistrationStore{registerErr: duplicate.err}
			service := NewSignUpService(true, &recordingSignUpRateLimiter{
				decision: RateLimitDecision{ReservationID: "reservation-duplicate"},
			}, store, testPasswordHasher(), policy)
			_, err := service.SignUp(context.Background(), SignUpCommand{
				Username: "alice", Email: "alice@example.com", Password: "password1234",
				ClientIP: "203.0.113.10", RequestID: "request-duplicate",
			})
			var validation *ValidationError
			if !errors.As(err, &validation) {
				t.Fatalf("duplicate error = %v; want ValidationError", err)
			}
			assertCode(t, validation, duplicate.field, "duplicate")
			if len(store.calls) != 2 || store.calls[0] != "register" || store.calls[1] != "failure" {
				t.Fatalf("duplicate calls = %v; want register then failure", store.calls)
			}
		})
	}
}

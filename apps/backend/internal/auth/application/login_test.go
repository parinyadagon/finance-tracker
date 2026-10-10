package application

import (
	"context"
	"errors"
	"testing"
	"time"
)

type loginLimiterCall struct {
	scope RateLimitScope
	key   string
}

type loginLimiterStub struct {
	decisions []RateLimitDecision
	errors    []error
	calls     []loginLimiterCall
}

func (s *loginLimiterStub) Reserve(
	_ context.Context,
	scope RateLimitScope,
	key string,
	_ string,
	_ RateLimitPolicy,
) (RateLimitDecision, error) {
	index := len(s.calls)
	s.calls = append(s.calls, loginLimiterCall{scope: scope, key: key})
	var err error
	if index < len(s.errors) {
		err = s.errors[index]
	}
	if index < len(s.decisions) {
		return s.decisions[index], err
	}
	return RateLimitDecision{}, err
}

type loginStoreStub struct {
	account         LoginAccount
	findErr         error
	findIdentifiers []string
	success         LoginSuccess
	failures        []LoginFailure
	authenticateErr error
	expiresAt       time.Time
	recordErr       error
}

func (s *loginStoreStub) FindAccount(_ context.Context, identifier string) (LoginAccount, error) {
	s.findIdentifiers = append(s.findIdentifiers, identifier)
	return s.account, s.findErr
}

func (s *loginStoreStub) Authenticate(_ context.Context, success LoginSuccess) (time.Time, error) {
	s.success = success
	return s.expiresAt, s.authenticateErr
}

func (s *loginStoreStub) RecordFailure(_ context.Context, failure LoginFailure) error {
	s.failures = append(s.failures, failure)
	return s.recordErr
}

type passwordVerifierStub struct {
	matched bool
	err     error
	hash    string
}

func (s *passwordVerifierStub) Verify(_ context.Context, _ string, hash string) (bool, error) {
	s.hash = hash
	return s.matched, s.err
}

func newLoginTestService(
	limiter *loginLimiterStub,
	store *loginStoreStub,
	verifier *passwordVerifierStub,
) *LoginService {
	ip, _ := NewRateLimitPolicy(20, 15*time.Minute)
	account, _ := NewRateLimitPolicy(5, 15*time.Minute)
	delay, _ := NewProgressiveDelayPolicy(250*time.Millisecond, 2*time.Second)
	return NewLoginService(limiter, store, verifier, "dummy-hash", ip, account, delay)
}

func allowedLoginLimiter() *loginLimiterStub {
	return &loginLimiterStub{decisions: []RateLimitDecision{
		{ReservationID: "ip-reservation", ActiveAttempts: 2},
		{ReservationID: "account-reservation", ActiveAttempts: 3},
	}}
}

func TestLoginAuthenticatesAndRotatesOnlyThePresentedSession(t *testing.T) {
	limiter := allowedLoginLimiter()
	store := &loginStoreStub{expiresAt: time.Date(2030, 1, 2, 3, 4, 5, 123000000, time.UTC), account: LoginAccount{
		UserID: "user-1", Username: "alice", Email: "Alice@example.com", PasswordHash: "stored-hash",
	}}
	verifier := &passwordVerifierStub{matched: true}
	service := newLoginTestService(limiter, store, verifier)

	result, err := service.Login(context.Background(), LoginCommand{
		Identifier: "  ALICE  ", Password: "password1234", ClientIP: "127.0.0.1",
		RequestID: "request-1", PreviousSessionToken: "old-session",
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.UserID != "user-1" || result.Username != "alice" || result.Email != "Alice@example.com" || result.SessionToken == "" {
		t.Fatalf("unexpected login result: %#v", result)
	}
	if !result.ExpiresAt.Equal(store.expiresAt) {
		t.Fatal("login did not return persisted expiry")
	}
	if verifier.hash != "stored-hash" || store.success.Account.UserID != "user-1" {
		t.Fatalf("login did not verify and persist the account: %#v %#v", verifier, store.success)
	}
	if store.success.SessionTokenHash != HashSessionToken(result.SessionToken) {
		t.Fatal("persisted session hash does not match the issued token")
	}
	if store.success.PreviousSessionTokenHash == nil || *store.success.PreviousSessionTokenHash != HashSessionToken("old-session") {
		t.Fatal("presented session was not scoped for rotation")
	}
	if len(limiter.calls) != 2 || limiter.calls[0].scope != RateLimitLoginIP || limiter.calls[1].scope != RateLimitLoginAccount ||
		limiter.calls[1].key != "user:user-1" {
		t.Fatalf("unexpected rate-limit calls: %#v", limiter.calls)
	}
	if len(store.findIdentifiers) != 1 || store.findIdentifiers[0] != "alice" {
		t.Fatalf("unexpected account lookups: %#v", store.findIdentifiers)
	}
}

func TestLoginUsesTheSameFailureForMissingAccountAndWrongPassword(t *testing.T) {
	for _, tt := range []struct {
		name     string
		store    *loginStoreStub
		verifier *passwordVerifierStub
		wantHash string
		wantKey  string
	}{
		{name: "missing account", store: &loginStoreStub{findErr: ErrAccountMissing}, verifier: &passwordVerifierStub{}, wantHash: "dummy-hash", wantKey: "identifier:alice"},
		{name: "wrong password", store: &loginStoreStub{account: LoginAccount{UserID: "user-1", PasswordHash: "stored-hash"}}, verifier: &passwordVerifierStub{}, wantHash: "stored-hash", wantKey: "user:user-1"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			limiter := allowedLoginLimiter()
			service := newLoginTestService(limiter, tt.store, tt.verifier)
			_, err := service.Login(context.Background(), LoginCommand{
				Identifier: "alice", Password: "wrong", ClientIP: "127.0.0.1", RequestID: "request-1",
			})
			var failure *LoginFailureError
			if !errors.As(err, &failure) || failure.Delay != time.Second {
				t.Fatalf("login error = %#v; want one-second generic failure", err)
			}
			if tt.verifier.hash != tt.wantHash || len(tt.store.failures) != 1 || tt.store.failures[0].Outcome != "failure" {
				t.Fatalf("unexpected verification/failure: %#v %#v", tt.verifier, tt.store.failures)
			}
			if limiter.calls[1].key != tt.wantKey {
				t.Fatalf("account rate-limit key = %q; want %q", limiter.calls[1].key, tt.wantKey)
			}
		})
	}
}

func TestLoginIPRateLimitStopsBeforeAccountLookupAndReservation(t *testing.T) {
	limiter := &loginLimiterStub{decisions: []RateLimitDecision{
		{Limited: true, ActiveAttempts: 20, RetryAfter: 9 * time.Second},
	}}
	store := &loginStoreStub{account: LoginAccount{UserID: "user-1"}}
	verifier := &passwordVerifierStub{matched: true}
	service := newLoginTestService(limiter, store, verifier)
	_, err := service.Login(context.Background(), LoginCommand{
		Identifier: "alice", Password: "correct", ClientIP: "127.0.0.1", RequestID: "request-1",
	})
	var limited *LoginRateLimitedError
	if !errors.As(err, &limited) || limited.Delay != 2*time.Second || limited.RetryAfter != 9*time.Second {
		t.Fatalf("login error = %#v", err)
	}
	if len(limiter.calls) != 1 || limiter.calls[0].scope != RateLimitLoginIP || len(store.findIdentifiers) != 0 || verifier.hash != "" {
		t.Fatalf("IP-limited request crossed the IP gate: %#v %#v %#v", limiter.calls, store.findIdentifiers, verifier)
	}
	if len(store.failures) != 1 || store.failures[0].Outcome != "rate_limited" || len(store.failures[0].Reservations.IDs()) != 0 {
		t.Fatalf("unexpected IP-limited record: %#v", store.failures)
	}
}

func TestLoginAccountRateLimitUsesTheStrictestDecisionAndFinalizesIPReservation(t *testing.T) {
	limiter := &loginLimiterStub{decisions: []RateLimitDecision{
		{ReservationID: "ip-reservation", ActiveAttempts: 4},
		{Limited: true, ActiveAttempts: 5, RetryAfter: 9 * time.Second},
	}}
	store := &loginStoreStub{findErr: ErrAccountMissing}
	verifier := &passwordVerifierStub{}
	service := newLoginTestService(limiter, store, verifier)
	_, err := service.Login(context.Background(), LoginCommand{
		Identifier: " ", Password: "wrong", ClientIP: "127.0.0.1", RequestID: "request-1",
	})
	var limited *LoginRateLimitedError
	if !errors.As(err, &limited) || limited.Delay != 2*time.Second || limited.RetryAfter != 9*time.Second {
		t.Fatalf("login error = %#v", err)
	}
	if len(store.failures) != 1 || store.failures[0].Outcome != "rate_limited" ||
		store.failures[0].Reservations.IP != "ip-reservation" || store.failures[0].Reservations.Account != "" {
		t.Fatalf("unexpected rate-limited record: %#v", store.failures)
	}
	if limiter.calls[1].key != "identifier:" {
		t.Fatalf("blank identifier was not canonicalized safely: %#v", limiter.calls)
	}
	if verifier.hash != "" {
		t.Fatalf("account-limited request verified a password: %#v", verifier)
	}
}

func TestLoginFinalizesTheFirstReservationWhenTheSecondReservationFails(t *testing.T) {
	want := errors.New("account limiter unavailable")
	limiter := &loginLimiterStub{
		decisions: []RateLimitDecision{{ReservationID: "ip-reservation"}, {}},
		errors:    []error{nil, want},
	}
	store := &loginStoreStub{account: LoginAccount{UserID: "user-1"}}
	service := newLoginTestService(limiter, store, &passwordVerifierStub{})
	_, err := service.Login(context.Background(), LoginCommand{
		Identifier: "alice", Password: "wrong", ClientIP: "127.0.0.1", RequestID: "request-1",
	})
	if !errors.Is(err, want) || len(store.failures) != 1 || store.failures[0].Reservations.IP != "ip-reservation" {
		t.Fatalf("error/failure = %v/%#v", err, store.failures)
	}
}

func TestLoginDoesNotReturnTokenOrExpiryWhenSessionCommitFails(t *testing.T) {
	want := errors.New("login commit failed")
	store := &loginStoreStub{
		account:   LoginAccount{UserID: "user-1", Username: "alice", PasswordHash: "stored-hash"},
		expiresAt: time.Now().Add(SessionAbsoluteLifetime), authenticateErr: want,
	}
	result, err := newLoginTestService(allowedLoginLimiter(), store, &passwordVerifierStub{matched: true}).Login(
		context.Background(), LoginCommand{Identifier: "alice", Password: "password1234", RequestID: "failed-commit"})
	if !errors.Is(err, want) || result != (LoginResult{}) || len(store.failures) != 1 {
		t.Fatalf("failed commit returned result/error/failures = %#v/%v/%#v", result, err, store.failures)
	}
}

func TestLoginMapsStalePasswordFailureAndPreservesFailureRecordingErrors(t *testing.T) {
	recordErr := errors.New("failure recording unavailable")
	for _, tt := range []struct {
		name      string
		recordErr error
	}{
		{name: "generic delayed failure"},
		{name: "failure recording error", recordErr: recordErr},
	} {
		t.Run(tt.name, func(t *testing.T) {
			store := &loginStoreStub{
				account:         LoginAccount{UserID: "user-1", PasswordHash: "verified-hash"},
				authenticateErr: ErrLoginFailed, recordErr: tt.recordErr,
			}
			result, err := newLoginTestService(allowedLoginLimiter(), store, &passwordVerifierStub{matched: true}).Login(
				context.Background(), LoginCommand{Identifier: "alice", Password: "password1234", RequestID: "stale-password"})
			if result != (LoginResult{}) {
				t.Fatal("stale password returned a nonempty login result")
			}
			var failure *LoginFailureError
			if tt.recordErr != nil {
				if !errors.Is(err, tt.recordErr) || errors.As(err, &failure) {
					t.Fatalf("login error = %v; want failure recording error", err)
				}
			} else if !errors.As(err, &failure) || failure.Delay != time.Second || !errors.Is(err, ErrLoginFailed) {
				t.Fatalf("login error = %v; want one-second generic failure", err)
			}
			if len(store.failures) != 1 {
				t.Fatalf("failure records = %d; want 1", len(store.failures))
			}
			if got := store.failures[0]; got != (LoginFailure{
				UserID: "user-1", Reservations: LoginReservations{IP: "ip-reservation", Account: "account-reservation"},
				RequestID: "stale-password", Outcome: "failure",
			}) {
				t.Fatalf("failure record = %#v; want account failure with both reservations", got)
			}
			if store.success.Account.PasswordHash != "verified-hash" {
				t.Fatal("authenticate did not receive the verified password hash")
			}
		})
	}
}

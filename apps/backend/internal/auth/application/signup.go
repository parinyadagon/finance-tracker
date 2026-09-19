package application

import (
	"context"
	"errors"
	"time"
)

type RateLimitedError struct {
	RetryAfter time.Duration
}

func (e *RateLimitedError) Error() string { return ErrSignUpLimited.Error() }
func (e *RateLimitedError) Unwrap() error { return ErrSignUpLimited }

type ValidationError struct {
	FieldErrors map[string][]string
}

func (e *ValidationError) Error() string { return "signup validation failed" }

var (
	ErrSignUpDisabled = errors.New("signup disabled")
	ErrSignUpLimited  = errors.New("signup rate limited")
)

type SignUpCommand struct {
	Username  string
	Email     string
	Password  string
	ClientIP  string
	RequestID string
}

type SignUpResult struct {
	UserID       string
	Username     string
	Email        string
	SessionToken string
}

type SignUpRateLimiter interface {
	Reserve(context.Context, RateLimitScope, string, string, RateLimitPolicy) (RateLimitDecision, error)
}

type SignUpService struct {
	enabled       bool
	rateLimiter   SignUpRateLimiter
	registrations RegistrationStore
	passwords     PasswordHasher
	policy        RateLimitPolicy
}

func NewSignUpService(
	enabled bool,
	rateLimiter SignUpRateLimiter,
	registrations RegistrationStore,
	passwords PasswordHasher,
	policy RateLimitPolicy,
) *SignUpService {
	return &SignUpService{
		enabled:       enabled,
		rateLimiter:   rateLimiter,
		registrations: registrations,
		passwords:     passwords,
		policy:        policy,
	}
}

func (s *SignUpService) Availability() bool {
	return s.enabled
}

func (s *SignUpService) SignUp(ctx context.Context, command SignUpCommand) (SignUpResult, error) {
	if !s.enabled {
		return SignUpResult{}, ErrSignUpDisabled
	}
	decision, err := s.rateLimiter.Reserve(
		ctx, RateLimitSignupIP, command.ClientIP, command.RequestID, s.policy,
	)
	if err != nil {
		return SignUpResult{}, err
	}
	if decision.Limited {
		if err := s.registrations.RecordRateLimited(ctx, SignUpRateLimited{RequestID: command.RequestID}); err != nil {
			return SignUpResult{}, err
		}
		return SignUpResult{}, &RateLimitedError{RetryAfter: decision.RetryAfter}
	}
	fieldErrors := make(map[string][]string)
	username, usernameErr := NormalizeUsername(command.Username)
	if usernameErr != nil {
		fieldErrors["username"] = []string{"invalid"}
	}
	email, emailErr := NormalizeEmail(command.Email)
	if emailErr != nil {
		fieldErrors["email"] = []string{"invalid"}
	}
	if err := ValidatePassword(command.Password); err != nil {
		fieldErrors["password"] = []string{"invalid"}
	}
	if len(fieldErrors) > 0 {
		return SignUpResult{}, s.recordFailure(ctx, decision.ReservationID, command.RequestID,
			&ValidationError{FieldErrors: fieldErrors})
	}
	passwordHash, err := s.passwords.Hash(ctx, command.Password)
	if err != nil {
		return SignUpResult{}, s.recordFailure(ctx, decision.ReservationID, command.RequestID, err)
	}
	sessionToken, sessionTokenHash, err := GenerateSessionToken()
	if err != nil {
		return SignUpResult{}, s.recordFailure(ctx, decision.ReservationID, command.RequestID, err)
	}
	registered, err := s.registrations.Register(ctx, SignupRegistration{
		Username:               username,
		Email:                  email.Value,
		EmailComparisonKey:     email.ComparisonKey,
		PasswordHash:           passwordHash,
		SessionTokenHash:       sessionTokenHash,
		RateLimitReservationID: decision.ReservationID,
		RequestID:              command.RequestID,
	})
	if err != nil {
		failure := err
		switch {
		case errors.Is(err, ErrDuplicateUsername):
			failure = &ValidationError{FieldErrors: map[string][]string{"username": {"duplicate"}}}
		case errors.Is(err, ErrDuplicateEmail):
			failure = &ValidationError{FieldErrors: map[string][]string{"email": {"duplicate"}}}
		}
		return SignUpResult{}, s.recordFailure(ctx, decision.ReservationID, command.RequestID, failure)
	}
	return SignUpResult{
		UserID:       registered.UserID,
		Username:     username,
		Email:        email.Value,
		SessionToken: sessionToken,
	}, nil
}

func (s *SignUpService) recordFailure(
	ctx context.Context,
	reservationID RateLimitReservationID,
	requestID string,
	failure error,
) error {
	if err := s.registrations.RecordFailure(ctx, SignupFailure{
		RateLimitReservationID: reservationID,
		RequestID:              requestID,
	}); err != nil {
		return err
	}
	return failure
}

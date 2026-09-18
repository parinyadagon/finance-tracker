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
	policy        RateLimitPolicy
}

func NewSignUpService(
	enabled bool,
	rateLimiter SignUpRateLimiter,
	registrations RegistrationStore,
	policy RateLimitPolicy,
) *SignUpService {
	return &SignUpService{
		enabled:       enabled,
		rateLimiter:   rateLimiter,
		registrations: registrations,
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
	username, err := NormalizeUsername(command.Username)
	if err != nil {
		return SignUpResult{}, err
	}
	email, err := NormalizeEmail(command.Email)
	if err != nil {
		return SignUpResult{}, err
	}
	passwordHash, err := HashPassword(command.Password)
	if err != nil {
		return SignUpResult{}, err
	}
	sessionToken, sessionTokenHash, err := GenerateSessionToken()
	if err != nil {
		return SignUpResult{}, err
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
		return SignUpResult{}, err
	}
	return SignUpResult{
		UserID:       registered.UserID,
		Username:     username,
		Email:        email.Value,
		SessionToken: sessionToken,
	}, nil
}

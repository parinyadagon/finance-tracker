package application

import (
	"context"
	"errors"
)

var (
	ErrDuplicateUsername = errors.New("duplicate username")
	ErrDuplicateEmail    = errors.New("duplicate email")
)

type SignupRegistration struct {
	Username               string
	Email                  string
	EmailComparisonKey     string
	PasswordHash           string
	SessionTokenHash       TokenHash
	RateLimitReservationID RateLimitReservationID
	RequestID              string
}

type RegisteredUser struct {
	UserID string
}

type SignupFailure struct {
	RateLimitReservationID RateLimitReservationID
	RequestID              string
}

type SignUpRateLimited struct {
	RequestID string
}

type RegistrationStore interface {
	Register(context.Context, SignupRegistration) (RegisteredUser, error)
	RecordFailure(context.Context, SignupFailure) error
	RecordRateLimited(context.Context, SignUpRateLimited) error
}

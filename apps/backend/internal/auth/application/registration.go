package application

import "context"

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

type RegistrationStore interface {
	Register(context.Context, SignupRegistration) (RegisteredUser, error)
}

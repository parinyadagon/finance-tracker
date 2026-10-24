package application

import "time"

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
	UserID    string
	ExpiresAt time.Time
}

type SignupFailure struct {
	RateLimitReservationID RateLimitReservationID
	RequestID              string
}

type SignUpRateLimited struct {
	RequestID string
}

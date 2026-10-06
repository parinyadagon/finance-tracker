package application

import "errors"

var (
	ErrInvalidUsername              = errors.New("invalid username")
	ErrInvalidEmail                 = errors.New("invalid email")
	ErrInvalidPassword              = errors.New("invalid password")
	ErrCredentialRandom             = errors.New("credential random generation failed")
	ErrInvalidHasher                = errors.New("invalid password hasher configuration")
	ErrInvalidPasswordHash          = errors.New("invalid password hash")
	ErrSignUpDisabled               = errors.New("signup disabled")
	ErrSignUpLimited                = errors.New("signup rate limited")
	ErrLoginFailed                  = errors.New("login failed")
	ErrLoginLimited                 = errors.New("login rate limited")
	ErrAccountMissing               = errors.New("login account missing")
	ErrDuplicateUsername            = errors.New("duplicate username")
	ErrDuplicateEmail               = errors.New("duplicate email")
	ErrInvalidRateLimitInput        = errors.New("invalid rate limit input")
	ErrRateLimitReservationMissing  = errors.New("rate limit reservation not found")
	ErrRateLimitReservationConflict = errors.New("rate limit reservation outcome conflicts with existing outcome")
	ErrUnauthenticated              = errors.New("unauthenticated")
)

type ValidationError struct {
	FieldErrors map[string][]string
}

func (e *ValidationError) Error() string { return "auth validation failed" }

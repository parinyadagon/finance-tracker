package application

import "context"

type RegistrationStore interface {
	Register(context.Context, SignupRegistration) (RegisteredUser, error)
	RecordFailure(context.Context, SignupFailure) error
	RecordRateLimited(context.Context, SignUpRateLimited) error
}

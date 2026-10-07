package application

import "context"

type PasswordChangeStore interface {
	Change(context.Context, PasswordChange) error
	RecordFailure(context.Context, PasswordChangeFailure) error
}

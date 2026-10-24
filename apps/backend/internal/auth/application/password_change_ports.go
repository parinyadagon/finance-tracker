package application

import "context"

type PasswordChangeStore interface {
	CheckActiveSession(context.Context, TokenHash) error
	Change(context.Context, PasswordChange) error
	RecordFailure(context.Context, PasswordChangeFailure) error
}

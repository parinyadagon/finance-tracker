package application

import "context"

type SessionRepository interface {
	Current(context.Context, TokenHash) (CurrentSession, error)
}

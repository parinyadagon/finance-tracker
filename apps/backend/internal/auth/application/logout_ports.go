package application

import "context"

type LogoutStore interface {
	Revoke(context.Context, TokenHash, string) (bool, error)
}

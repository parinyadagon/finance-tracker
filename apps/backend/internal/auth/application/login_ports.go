package application

import (
	"context"
	"time"
)

type LoginStore interface {
	FindAccount(context.Context, string) (LoginAccount, error)
	Authenticate(context.Context, LoginSuccess) (time.Time, error)
	RecordFailure(context.Context, LoginFailure) error
}

type LoginRateLimiter interface {
	Reserve(context.Context, RateLimitScope, string, string, RateLimitPolicy) (RateLimitDecision, error)
}

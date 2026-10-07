package application

import "context"

type SignUpRateLimiter interface {
	Reserve(context.Context, RateLimitScope, string, string, RateLimitPolicy) (RateLimitDecision, error)
}

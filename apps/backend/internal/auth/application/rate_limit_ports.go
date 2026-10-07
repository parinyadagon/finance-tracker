package application

import "context"

type RateLimitReservationStore interface {
	Reserve(context.Context, RateLimitReservationRequest) (RateLimitDecision, error)
	Complete(context.Context, RateLimitReservationID, RateLimitOutcome) error
}

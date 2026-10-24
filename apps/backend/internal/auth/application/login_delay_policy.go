package application

import (
	"time"
)

type ProgressiveDelayPolicy struct {
	base time.Duration
	max  time.Duration
}

func NewProgressiveDelayPolicy(base, max time.Duration) (ProgressiveDelayPolicy, error) {
	if base <= 0 || max < base {
		return ProgressiveDelayPolicy{}, ErrInvalidRateLimitInput
	}
	return ProgressiveDelayPolicy{base: base, max: max}, nil
}

func (p ProgressiveDelayPolicy) Delay(activeAttempts int) time.Duration {
	if activeAttempts <= 0 || p.base <= 0 || p.max < p.base {
		return 0
	}
	delay := p.base
	for attempt := 1; attempt < activeAttempts && delay < p.max; attempt++ {
		if delay > p.max/2 {
			return p.max
		}
		delay *= 2
	}
	if delay > p.max {
		return p.max
	}
	return delay
}

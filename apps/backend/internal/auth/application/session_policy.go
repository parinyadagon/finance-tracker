package application

import "time"

const (
	SessionAbsoluteLifetime = 30 * 24 * time.Hour
	SessionIdleTimeout      = 7 * 24 * time.Hour
	SessionTouchInterval    = 15 * time.Minute
)

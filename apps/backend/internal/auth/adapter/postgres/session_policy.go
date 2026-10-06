package postgres

import (
	"time"

	"finance-tracker/apps/api/internal/auth/application"
)

// Keep PostgreSQL calendar-day intervals rather than converting days to seconds.
const (
	sessionAbsoluteDays = int(application.SessionAbsoluteLifetime / (24 * time.Hour))
	sessionIdleDays     = int(application.SessionIdleTimeout / (24 * time.Hour))
	sessionTouchMinutes = int(application.SessionTouchInterval / time.Minute)
)

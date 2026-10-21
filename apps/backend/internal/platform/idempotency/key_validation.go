package idempotency

import (
	"regexp"
)

var keyPattern = regexp.MustCompile(`^[A-Za-z0-9._~:-]{16,128}$`)

func ValidKey(key string) bool { return keyPattern.MatchString(key) }

package application

import (
	"golang.org/x/text/unicode/norm"
	"strings"
)

func LoginAccountRateLimitKey(userID, identifier string) string {
	if userID != "" {
		return "user:" + userID
	}
	return "identifier:" + NormalizeLoginIdentifier(identifier)
}

func NormalizeLoginIdentifier(identifier string) string {
	return strings.ToLower(norm.NFC.String(strings.TrimSpace(identifier)))
}

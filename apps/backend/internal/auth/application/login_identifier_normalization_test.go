package application

import (
	"testing"
)

func TestLoginAccountRateLimitKeyUsesStableAccountIdentityAndSafeFallback(t *testing.T) {
	for _, identifier := range []string{"alice", "Alice@example.com"} {
		if got := LoginAccountRateLimitKey("user-1", identifier); got != "user:user-1" {
			t.Fatalf("account key for %q = %q", identifier, got)
		}
	}
	if got := LoginAccountRateLimitKey("", "  USE\u0301R@Example.COM  "); got != "identifier:usér@example.com" {
		t.Fatalf("fallback key = %q", got)
	}
	if got := LoginAccountRateLimitKey("", "   "); got != "identifier:" {
		t.Fatalf("blank fallback key = %q", got)
	}
}

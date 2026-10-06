package authhttp

import (
	"net/http/httptest"
	"testing"
)

func TestCanonicalClientIPRespectsTrustBoundary(t *testing.T) {
	for _, test := range []struct {
		name, peer, forwarded, want string
		trusted                     bool
	}{
		{name: "peer ignores spoofed header", peer: "203.0.113.1:1234", forwarded: "198.51.100.1", want: "203.0.113.1"},
		{name: "IPv6 peer", peer: "[2001:db8::1]:1234", want: "2001:db8::1"},
		{name: "trusted IPv4", peer: "127.0.0.1:1234", forwarded: " 203.0.113.2 ", trusted: true, want: "203.0.113.2"},
		{name: "trusted IPv6 normalized", forwarded: "2001:db8:0:0:0:0:0:2", trusted: true, want: "2001:db8::2"},
		{name: "missing trusted header", peer: "127.0.0.1:1234", trusted: true},
		{name: "multiple forwarded values", forwarded: "203.0.113.1, 203.0.113.2", trusted: true},
		{name: "invalid forwarded address", forwarded: "example.com", trusted: true},
		{name: "invalid peer", peer: "example.com:1234"},
		{name: "peer missing port", peer: "203.0.113.1"},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest("POST", "/api/auth/login", nil)
			request.RemoteAddr = test.peer
			request.Header.Set("X-Forwarded-For", test.forwarded)
			got, err := canonicalClientIP(request, test.trusted)
			if test.want == "" {
				if err == nil {
					t.Fatal("invalid address accepted")
				}
			} else if err != nil || got != test.want {
				t.Fatalf("client IP/error = %q/%v; want %q", got, err, test.want)
			}
		})
	}
}

package webcookie

import (
	"net/http"
	"time"
)

const (
	developmentSessionName = "finance_session"
	secureSessionName      = "__Host-finance_session"
	developmentCSRFName    = "finance_csrf"
	secureCSRFName         = "__Host-finance_csrf"
)

type Policy struct {
	forceSecure bool
}

func NewPolicy(forceSecure bool) Policy {
	return Policy{forceSecure: forceSecure}
}

func (p Policy) SessionName(request *http.Request) string {
	if p.Secure(request) {
		return secureSessionName
	}
	return developmentSessionName
}

func (p Policy) CSRFName(request *http.Request) string {
	if p.Secure(request) {
		return secureCSRFName
	}
	return developmentCSRFName
}

func (p Policy) Session(request *http.Request, value string, expires time.Time) *http.Cookie {
	return &http.Cookie{
		Name:     p.SessionName(request),
		Value:    value,
		Path:     "/",
		Expires:  expires.UTC(),
		MaxAge:   int(time.Until(expires).Round(time.Second) / time.Second),
		HttpOnly: true,
		Secure:   p.Secure(request),
		SameSite: http.SameSiteStrictMode,
	}
}

func (p Policy) ExpiredSession(request *http.Request) *http.Cookie {
	return p.expired(request, p.SessionName(request), true)
}

func (p Policy) ExpiredCSRF(request *http.Request) *http.Cookie {
	return p.expired(request, p.CSRFName(request), false)
}

func (p Policy) expired(request *http.Request, name string, httpOnly bool) *http.Cookie {
	return &http.Cookie{
		Name:     name,
		Path:     "/",
		Expires:  time.Unix(1, 0).UTC(),
		MaxAge:   -1,
		HttpOnly: httpOnly,
		Secure:   p.Secure(request),
		SameSite: http.SameSiteStrictMode,
	}
}

func (p Policy) Secure(request *http.Request) bool {
	return p.forceSecure || request.TLS != nil || request.Header.Get("X-Forwarded-Proto") == "https"
}

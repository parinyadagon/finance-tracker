package application

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"strings"
	"time"
)

var (
	ErrInvalidRateLimitInput        = errors.New("invalid rate limit input")
	ErrRateLimitReservationMissing  = errors.New("rate limit reservation not found")
	ErrRateLimitReservationConflict = errors.New("rate limit reservation outcome conflicts with existing outcome")
)

type RateLimitScope string

const (
	RateLimitSignupIP     RateLimitScope = "signup_ip"
	RateLimitLoginIP      RateLimitScope = "login_ip"
	RateLimitLoginAccount RateLimitScope = "login_account"
)

func (s RateLimitScope) valid() bool {
	switch s {
	case RateLimitSignupIP, RateLimitLoginIP, RateLimitLoginAccount:
		return true
	default:
		return false
	}
}

func (s RateLimitScope) countsSuccess() bool {
	return s == RateLimitSignupIP
}

type RateLimitOutcome string

const (
	RateLimitSuccess RateLimitOutcome = "success"
	RateLimitFailure RateLimitOutcome = "failure"
)

func (o RateLimitOutcome) valid() bool {
	return o == RateLimitSuccess || o == RateLimitFailure
}

type RateLimitHMACSecret [sha256.Size]byte

type RateLimitKeyHash [sha256.Size]byte

type RateLimitReservationID string

type RateLimitPolicy struct {
	limit  int
	window time.Duration
}

func NewRateLimitPolicy(limit int, window time.Duration) (RateLimitPolicy, error) {
	if limit <= 0 || window <= 0 {
		return RateLimitPolicy{}, ErrInvalidRateLimitInput
	}
	return RateLimitPolicy{limit: limit, window: window}, nil
}

func (p RateLimitPolicy) valid() bool {
	return p.limit > 0 && p.window > 0
}

type RateLimitReservationRequest struct {
	Scope        RateLimitScope
	KeyHash      RateLimitKeyHash
	RequestID    string
	Limit        int
	Window       time.Duration
	CountSuccess bool
}

type RateLimitDecision struct {
	ReservationID  RateLimitReservationID
	Limited        bool
	RetryAfter     time.Duration
	ActiveAttempts int
}

type RateLimitReservationStore interface {
	Reserve(context.Context, RateLimitReservationRequest) (RateLimitDecision, error)
	Complete(context.Context, RateLimitReservationID, RateLimitOutcome) error
}

type RateLimitGuard struct {
	store  RateLimitReservationStore
	secret RateLimitHMACSecret
}

func NewRateLimitGuard(store RateLimitReservationStore, secret RateLimitHMACSecret) *RateLimitGuard {
	return &RateLimitGuard{store: store, secret: secret}
}

func (g *RateLimitGuard) Reserve(
	ctx context.Context,
	scope RateLimitScope,
	canonicalKey string,
	requestID string,
	policy RateLimitPolicy,
) (RateLimitDecision, error) {
	if !scope.valid() || strings.TrimSpace(canonicalKey) == "" || strings.TrimSpace(requestID) == "" || !policy.valid() {
		return RateLimitDecision{}, ErrInvalidRateLimitInput
	}

	mac := hmac.New(sha256.New, g.secret[:])
	_, _ = mac.Write([]byte(scope))
	_, _ = mac.Write([]byte{0})
	_, _ = mac.Write([]byte(canonicalKey))
	var keyHash RateLimitKeyHash
	copy(keyHash[:], mac.Sum(nil))

	return g.store.Reserve(ctx, RateLimitReservationRequest{
		Scope:        scope,
		KeyHash:      keyHash,
		RequestID:    requestID,
		Limit:        policy.limit,
		Window:       policy.window,
		CountSuccess: scope.countsSuccess(),
	})
}

func (g *RateLimitGuard) Complete(
	ctx context.Context,
	reservationID RateLimitReservationID,
	outcome RateLimitOutcome,
) error {
	if strings.TrimSpace(string(reservationID)) == "" || !outcome.valid() {
		return ErrInvalidRateLimitInput
	}
	return g.store.Complete(ctx, reservationID, outcome)
}

package application

import (
	"context"
	"errors"
	"time"
)

var (
	ErrLoginFailed    = errors.New("login failed")
	ErrLoginLimited   = errors.New("login rate limited")
	ErrAccountMissing = errors.New("login account missing")
)

type LoginFailureError struct {
	Delay time.Duration
}

func (e *LoginFailureError) Error() string { return ErrLoginFailed.Error() }
func (e *LoginFailureError) Unwrap() error { return ErrLoginFailed }

type LoginRateLimitedError struct {
	Delay      time.Duration
	RetryAfter time.Duration
}

func (e *LoginRateLimitedError) Error() string { return ErrLoginLimited.Error() }
func (e *LoginRateLimitedError) Unwrap() error { return ErrLoginLimited }

type LoginCommand struct {
	Identifier           string
	Password             string
	ClientIP             string
	RequestID            string
	PreviousSessionToken string
}

type LoginResult struct {
	UserID       string
	Username     string
	Email        string
	SessionToken string
}

type LoginAccount struct {
	UserID       string
	Username     string
	Email        string
	PasswordHash string
}

type LoginReservations struct {
	IP      RateLimitReservationID
	Account RateLimitReservationID
}

func (r LoginReservations) IDs() []RateLimitReservationID {
	ids := make([]RateLimitReservationID, 0, 2)
	if r.IP != "" {
		ids = append(ids, r.IP)
	}
	if r.Account != "" {
		ids = append(ids, r.Account)
	}
	return ids
}

type LoginSuccess struct {
	Account                  LoginAccount
	SessionTokenHash         TokenHash
	PreviousSessionTokenHash *TokenHash
	Reservations             LoginReservations
	RequestID                string
}

type LoginFailure struct {
	UserID       string
	Reservations LoginReservations
	RequestID    string
	Outcome      string
}

type LoginStore interface {
	FindAccount(context.Context, string) (LoginAccount, error)
	Authenticate(context.Context, LoginSuccess) error
	RecordFailure(context.Context, LoginFailure) error
}

type LoginRateLimiter interface {
	Reserve(context.Context, RateLimitScope, string, string, RateLimitPolicy) (RateLimitDecision, error)
}

type LoginService struct {
	rateLimiter   LoginRateLimiter
	store         LoginStore
	passwords     PasswordVerifier
	dummyHash     string
	ipPolicy      RateLimitPolicy
	accountPolicy RateLimitPolicy
	delayPolicy   ProgressiveDelayPolicy
}

func NewLoginService(
	rateLimiter LoginRateLimiter,
	store LoginStore,
	passwords PasswordVerifier,
	dummyHash string,
	ipPolicy RateLimitPolicy,
	accountPolicy RateLimitPolicy,
	delayPolicy ProgressiveDelayPolicy,
) *LoginService {
	return &LoginService{
		rateLimiter: rateLimiter, store: store, passwords: passwords, dummyHash: dummyHash,
		ipPolicy: ipPolicy, accountPolicy: accountPolicy, delayPolicy: delayPolicy,
	}
}

func (s *LoginService) Login(ctx context.Context, command LoginCommand) (LoginResult, error) {
	reservations, decisions, err := s.reserve(ctx, command)
	if err != nil {
		return LoginResult{}, err
	}
	delay := s.delayPolicy.Delay(maxAttempts(decisions))
	if decisions[0].Limited || decisions[1].Limited {
		retryAfter := maxRetryAfter(decisions)
		err := s.store.RecordFailure(ctx, LoginFailure{
			Reservations: reservations, RequestID: command.RequestID, Outcome: "rate_limited",
		})
		if err != nil {
			return LoginResult{}, err
		}
		return LoginResult{}, &LoginRateLimitedError{Delay: delay, RetryAfter: retryAfter}
	}

	account, lookupErr := s.store.FindAccount(ctx, NormalizeLoginIdentifier(command.Identifier))
	passwordHash := account.PasswordHash
	if errors.Is(lookupErr, ErrAccountMissing) {
		passwordHash = s.dummyHash
	} else if lookupErr != nil {
		return LoginResult{}, s.recordFailure(ctx, reservations, command.RequestID, "", lookupErr)
	}
	matched, verifyErr := s.passwords.Verify(ctx, command.Password, passwordHash)
	if verifyErr != nil {
		return LoginResult{}, s.recordFailure(ctx, reservations, command.RequestID, account.UserID, verifyErr)
	}
	if lookupErr != nil || !matched {
		if err := s.store.RecordFailure(ctx, LoginFailure{
			UserID: account.UserID, Reservations: reservations, RequestID: command.RequestID, Outcome: "failure",
		}); err != nil {
			return LoginResult{}, err
		}
		return LoginResult{}, &LoginFailureError{Delay: delay}
	}

	sessionToken, sessionTokenHash, err := GenerateSessionToken()
	if err != nil {
		return LoginResult{}, s.recordFailure(ctx, reservations, command.RequestID, account.UserID, err)
	}
	var previousHash *TokenHash
	if command.PreviousSessionToken != "" {
		hash := HashSessionToken(command.PreviousSessionToken)
		previousHash = &hash
	}
	if err := s.store.Authenticate(ctx, LoginSuccess{
		Account: account, SessionTokenHash: sessionTokenHash, PreviousSessionTokenHash: previousHash,
		Reservations: reservations, RequestID: command.RequestID,
	}); err != nil {
		return LoginResult{}, s.recordFailure(ctx, reservations, command.RequestID, account.UserID, err)
	}
	return LoginResult{
		UserID: account.UserID, Username: account.Username, Email: account.Email, SessionToken: sessionToken,
	}, nil
}

func (s *LoginService) reserve(
	ctx context.Context,
	command LoginCommand,
) (LoginReservations, [2]RateLimitDecision, error) {
	var reservations LoginReservations
	var decisions [2]RateLimitDecision
	var err error
	decisions[0], err = s.rateLimiter.Reserve(
		ctx, RateLimitLoginIP, command.ClientIP, command.RequestID, s.ipPolicy,
	)
	if err != nil {
		return reservations, decisions, err
	}
	reservations.IP = decisions[0].ReservationID
	decisions[1], err = s.rateLimiter.Reserve(
		ctx, RateLimitLoginAccount, CanonicalLoginAccountKey(command.Identifier), command.RequestID, s.accountPolicy,
	)
	if err != nil {
		if failureErr := s.store.RecordFailure(ctx, LoginFailure{
			Reservations: reservations, RequestID: command.RequestID, Outcome: "failure",
		}); failureErr != nil {
			return reservations, decisions, failureErr
		}
		return reservations, decisions, err
	}
	reservations.Account = decisions[1].ReservationID
	return reservations, decisions, nil
}

func (s *LoginService) recordFailure(
	ctx context.Context,
	reservations LoginReservations,
	requestID string,
	userID string,
	cause error,
) error {
	if err := s.store.RecordFailure(ctx, LoginFailure{
		UserID: userID, Reservations: reservations, RequestID: requestID, Outcome: "failure",
	}); err != nil {
		return err
	}
	return cause
}

func maxAttempts(decisions [2]RateLimitDecision) int {
	if decisions[0].ActiveAttempts > decisions[1].ActiveAttempts {
		return decisions[0].ActiveAttempts
	}
	return decisions[1].ActiveAttempts
}

func maxRetryAfter(decisions [2]RateLimitDecision) time.Duration {
	if decisions[0].RetryAfter > decisions[1].RetryAfter {
		return decisions[0].RetryAfter
	}
	return decisions[1].RetryAfter
}

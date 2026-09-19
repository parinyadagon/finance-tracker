package application

import "context"

type LogoutCommand struct {
	SessionTokenHash TokenHash
	RequestID        string
}

type LogoutResult struct {
	Revoked bool
}

type LogoutStore interface {
	Revoke(context.Context, TokenHash, string) (bool, error)
}

type LogoutService struct {
	store LogoutStore
}

func NewLogoutService(store LogoutStore) *LogoutService {
	return &LogoutService{store: store}
}

func (s *LogoutService) Logout(ctx context.Context, command LogoutCommand) (LogoutResult, error) {
	revoked, err := s.store.Revoke(ctx, command.SessionTokenHash, command.RequestID)
	if err != nil {
		return LogoutResult{}, err
	}
	return LogoutResult{Revoked: revoked}, nil
}

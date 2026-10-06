package application

import "context"

type CurrentSession struct {
	UserID   string
	Username string
	Email    string
}

type SessionRepository interface {
	Current(context.Context, TokenHash) (CurrentSession, error)
}

type CurrentSessionService struct {
	repository SessionRepository
}

func NewCurrentSessionService(repository SessionRepository) *CurrentSessionService {
	return &CurrentSessionService{repository: repository}
}

func (s *CurrentSessionService) Lookup(ctx context.Context, rawToken string) (CurrentSession, error) {
	if rawToken == "" {
		return CurrentSession{}, ErrUnauthenticated
	}
	return s.repository.Current(ctx, HashSessionToken(rawToken))
}

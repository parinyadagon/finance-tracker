package application

import "context"

type ChangePasswordCommand struct {
	SessionTokenHash TokenHash
	Password         string
	RequestID        string
}

type PasswordChange struct {
	SessionTokenHash TokenHash
	PasswordHash     string
	RequestID        string
}

type PasswordChangeFailure struct {
	SessionTokenHash TokenHash
	RequestID        string
}

type PasswordChangeStore interface {
	Change(context.Context, PasswordChange) error
	RecordFailure(context.Context, PasswordChangeFailure) error
}

type ChangePasswordService struct {
	store     PasswordChangeStore
	passwords PasswordHasher
}

func NewChangePasswordService(store PasswordChangeStore, passwords PasswordHasher) *ChangePasswordService {
	return &ChangePasswordService{store: store, passwords: passwords}
}

func (s *ChangePasswordService) ChangePassword(ctx context.Context, command ChangePasswordCommand) error {
	passwordHash, err := s.passwords.Hash(ctx, command.Password)
	if err != nil {
		return err
	}
	return s.store.Change(ctx, PasswordChange{
		SessionTokenHash: command.SessionTokenHash,
		PasswordHash:     passwordHash,
		RequestID:        command.RequestID,
	})
}

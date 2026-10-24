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

type ChangePasswordService struct {
	store     PasswordChangeStore
	passwords PasswordHasher
}

func NewChangePasswordService(store PasswordChangeStore, passwords PasswordHasher) *ChangePasswordService {
	return &ChangePasswordService{store: store, passwords: passwords}
}

func (s *ChangePasswordService) ChangePassword(ctx context.Context, command ChangePasswordCommand) error {
	if err := ValidatePassword(command.Password); err != nil {
		return s.recordFailure(ctx, command, &ValidationError{
			FieldErrors: map[string][]string{"password": {"invalid"}},
		})
	}
	if err := s.store.CheckActiveSession(ctx, command.SessionTokenHash); err != nil {
		return s.recordFailure(ctx, command, err)
	}
	passwordHash, err := s.passwords.Hash(ctx, command.Password)
	if err != nil {
		return s.recordFailure(ctx, command, err)
	}
	return s.store.Change(ctx, PasswordChange{
		SessionTokenHash: command.SessionTokenHash,
		PasswordHash:     passwordHash,
		RequestID:        command.RequestID,
	})
}

func (s *ChangePasswordService) recordFailure(
	ctx context.Context,
	command ChangePasswordCommand,
	failure error,
) error {
	if err := s.store.RecordFailure(ctx, PasswordChangeFailure{
		SessionTokenHash: command.SessionTokenHash,
		RequestID:        command.RequestID,
	}); err != nil {
		return err
	}
	return failure
}

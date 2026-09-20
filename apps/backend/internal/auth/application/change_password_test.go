package application

import (
	"context"
	"testing"
)

type recordingPasswordChangeStore struct {
	change PasswordChange
	calls  []string
}

func (s *recordingPasswordChangeStore) Change(_ context.Context, change PasswordChange) error {
	s.calls = append(s.calls, "change")
	s.change = change
	return nil
}

func (s *recordingPasswordChangeStore) RecordFailure(_ context.Context, failure PasswordChangeFailure) error {
	s.calls = append(s.calls, "failure")
	return nil
}

func TestChangePasswordServiceHashesPasswordBeforeAtomicChange(t *testing.T) {
	store := &recordingPasswordChangeStore{}
	passwords := testPasswordHasher()
	service := NewChangePasswordService(store, passwords)
	tokenHash := HashSessionToken("session-token")

	err := service.ChangePassword(context.Background(), ChangePasswordCommand{
		SessionTokenHash: tokenHash,
		Password:         "  รหัสผ่านใหม่ที่ยาวพอ  ",
		RequestID:        "password-change-success",
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(passwords.calls) != 1 || passwords.calls[0] != "  รหัสผ่านใหม่ที่ยาวพอ  " {
		t.Fatalf("password hasher calls = %#v", passwords.calls)
	}
	if len(store.calls) != 1 || store.calls[0] != "change" {
		t.Fatalf("store calls = %#v", store.calls)
	}
	if store.change.SessionTokenHash != tokenHash || store.change.PasswordHash != passwords.hash ||
		store.change.RequestID != "password-change-success" {
		t.Fatalf("unexpected password change: %#v", store.change)
	}
}

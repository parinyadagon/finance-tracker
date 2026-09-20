package application

import (
	"context"
	"errors"
	"testing"
)

type recordingPasswordChangeStore struct {
	change     PasswordChange
	failure    PasswordChangeFailure
	failureErr error
	calls      []string
}

func (s *recordingPasswordChangeStore) Change(_ context.Context, change PasswordChange) error {
	s.calls = append(s.calls, "change")
	s.change = change
	return nil
}

func (s *recordingPasswordChangeStore) RecordFailure(_ context.Context, failure PasswordChangeFailure) error {
	s.calls = append(s.calls, "failure")
	s.failure = failure
	return s.failureErr
}

func TestChangePasswordServiceRecordsHashFailure(t *testing.T) {
	hashFailure := errors.New("hash capacity unavailable")
	store := &recordingPasswordChangeStore{}
	service := NewChangePasswordService(store, &recordingPasswordHasher{err: hashFailure})
	tokenHash := HashSessionToken("session-token")

	err := service.ChangePassword(context.Background(), ChangePasswordCommand{
		SessionTokenHash: tokenHash,
		Password:         "รหัสผ่านใหม่ยาวพอ",
		RequestID:        "password-change-hash-failure",
	})
	if !errors.Is(err, hashFailure) {
		t.Fatalf("error = %v; want hash failure", err)
	}
	if len(store.calls) != 1 || store.calls[0] != "failure" ||
		store.failure.SessionTokenHash != tokenHash || store.failure.RequestID != "password-change-hash-failure" {
		t.Fatalf("failure record = %v/%#v", store.calls, store.failure)
	}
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

func TestChangePasswordServiceRecordsValidationFailureWithoutHashing(t *testing.T) {
	store := &recordingPasswordChangeStore{}
	passwords := testPasswordHasher()
	service := NewChangePasswordService(store, passwords)
	tokenHash := HashSessionToken("session-token")

	err := service.ChangePassword(context.Background(), ChangePasswordCommand{
		SessionTokenHash: tokenHash,
		Password:         "สั้น",
		RequestID:        "password-change-invalid",
	})
	var validation *ValidationError
	if !errors.As(err, &validation) {
		t.Fatalf("error = %v; want ValidationError", err)
	}
	if codes := validation.FieldErrors["password"]; len(codes) != 1 || codes[0] != "invalid" {
		t.Fatalf("password errors = %v; want [invalid]", codes)
	}
	if len(passwords.calls) != 0 {
		t.Fatalf("invalid password was hashed: %#v", passwords.calls)
	}
	if len(store.calls) != 1 || store.calls[0] != "failure" ||
		store.failure.SessionTokenHash != tokenHash || store.failure.RequestID != "password-change-invalid" {
		t.Fatalf("failure record = %v/%#v", store.calls, store.failure)
	}
}

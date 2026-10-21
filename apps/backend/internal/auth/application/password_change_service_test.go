package application

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
)

type recordingPasswordChangeStore struct {
	change     PasswordChange
	failure    PasswordChangeFailure
	failureErr error
	calls      []string
	checkErr   error
	checkCalls []TokenHash
	contexts   []context.Context
	sequence   *[]string
	changeErr  error
}

func (s *recordingPasswordChangeStore) CheckActiveSession(ctx context.Context, tokenHash TokenHash) error {
	s.checkCalls = append(s.checkCalls, tokenHash)
	s.contexts = append(s.contexts, ctx)
	if s.sequence != nil {
		*s.sequence = append(*s.sequence, "check")
	}
	return s.checkErr
}

func (s *recordingPasswordChangeStore) Change(ctx context.Context, change PasswordChange) error {
	s.calls = append(s.calls, "change")
	s.contexts = append(s.contexts, ctx)
	if s.sequence != nil {
		*s.sequence = append(*s.sequence, "change")
	}
	s.change = change
	return s.changeErr
}

func (s *recordingPasswordChangeStore) RecordFailure(ctx context.Context, failure PasswordChangeFailure) error {
	s.calls = append(s.calls, "failure")
	s.contexts = append(s.contexts, ctx)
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

type passwordChangeHasherFunc func(context.Context, string) (string, error)

func (f passwordChangeHasherFunc) Hash(ctx context.Context, password string) (string, error) {
	return f(ctx, password)
}

func TestChangePasswordServiceChecksSessionBeforeHashAndChange(t *testing.T) {
	for _, password := range []string{strings.Repeat("ก", 12), strings.Repeat("ก", 128), "  รหัสผ่านใหม่ที่ยาวพอ  "} {
		t.Run(password, func(t *testing.T) {
			var sequence []string
			store := &recordingPasswordChangeStore{sequence: &sequence}
			tokenHash := HashSessionToken("checked-token")
			ctx := context.WithValue(context.Background(), struct{}{}, "request")
			hasher := passwordChangeHasherFunc(func(gotCtx context.Context, got string) (string, error) {
				sequence = append(sequence, "hash")
				if gotCtx != ctx || got != password {
					t.Fatal("hash did not receive the unchanged context/password")
				}
				return "new-hash", nil
			})
			if err := NewChangePasswordService(store, hasher).ChangePassword(ctx, ChangePasswordCommand{
				SessionTokenHash: tokenHash, Password: password, RequestID: "sequence",
			}); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(sequence, []string{"check", "hash", "change"}) ||
				!reflect.DeepEqual(store.checkCalls, []TokenHash{tokenHash}) {
				t.Fatalf("sequence/check arguments = %v/%v", sequence, store.checkCalls)
			}
			for _, gotCtx := range store.contexts {
				if gotCtx != ctx {
					t.Fatal("store did not receive the original context")
				}
			}
		})
	}
}

func TestChangePasswordServiceFailurePrecedence(t *testing.T) {
	queryFailure := errors.New("session query unavailable")
	hashFailure := errors.New("hash unavailable")
	recordingFailure := errors.New("event unavailable")
	for _, test := range []struct {
		name              string
		password          string
		checkErr, hashErr error
		checks, hashes    int
		validation        bool
	}{
		{name: "active invalid", password: "short", validation: true},
		{name: "inactive invalid", password: "short", checkErr: ErrUnauthenticated, validation: true},
		{name: "inactive", password: "valid-password", checkErr: ErrUnauthenticated, checks: 1},
		{name: "precheck infrastructure", password: "valid-password", checkErr: queryFailure, checks: 1},
		{name: "precheck cancellation", password: "valid-password", checkErr: context.Canceled, checks: 1},
		{name: "hash", password: "valid-password", hashErr: hashFailure, checks: 1, hashes: 1},
	} {
		for _, recordErr := range []error{nil, recordingFailure} {
			name := test.name + "/record succeeds"
			if recordErr != nil {
				name = test.name + "/record fails"
			}
			t.Run(name, func(t *testing.T) {
				store := &recordingPasswordChangeStore{checkErr: test.checkErr, failureErr: recordErr}
				passwords := &recordingPasswordHasher{err: test.hashErr}
				tokenHash := HashSessionToken("failure-token")
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				err := NewChangePasswordService(store, passwords).ChangePassword(ctx, ChangePasswordCommand{
					SessionTokenHash: tokenHash, Password: test.password, RequestID: "failure-precedence",
				})
				switch {
				case recordErr != nil:
					if !errors.Is(err, recordingFailure) || errors.Is(err, ErrUnauthenticated) {
						t.Fatalf("error = %v; want recording failure", err)
					}
				case test.validation:
					var validation *ValidationError
					if !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors,
						map[string][]string{"password": {"invalid"}}) {
						t.Fatalf("error = %v; want password validation", err)
					}
				default:
					want := test.checkErr
					if want == nil {
						want = test.hashErr
					}
					if !errors.Is(err, want) {
						t.Fatalf("error = %v; want %v", err, want)
					}
				}
				if len(store.checkCalls) != test.checks || len(passwords.calls) != test.hashes ||
					!reflect.DeepEqual(store.calls, []string{"failure"}) ||
					store.failure != (PasswordChangeFailure{SessionTokenHash: tokenHash, RequestID: "failure-precedence"}) {
					t.Fatalf("checks/hashes/store/failure = %v/%v/%v/%#v", store.checkCalls, passwords.calls, store.calls, store.failure)
				}
				for _, gotCtx := range store.contexts {
					if gotCtx != ctx {
						t.Fatal("failure handling replaced the request context")
					}
				}
			})
		}
	}
}

func TestChangePasswordServiceReturnsMutationFailureWithoutRecordingAgain(t *testing.T) {
	for _, mutationErr := range []error{ErrUnauthenticated, errors.New("mutation failed")} {
		store := &recordingPasswordChangeStore{changeErr: mutationErr}
		passwords := testPasswordHasher()
		err := NewChangePasswordService(store, passwords).ChangePassword(context.Background(), ChangePasswordCommand{
			SessionTokenHash: HashSessionToken("active-token"), Password: "valid-password",
		})
		if !errors.Is(err, mutationErr) || !reflect.DeepEqual(store.calls, []string{"change"}) || len(passwords.calls) != 1 {
			t.Fatalf("mutation result/calls/hash = %v/%v/%v", err, store.calls, passwords.calls)
		}
	}
}

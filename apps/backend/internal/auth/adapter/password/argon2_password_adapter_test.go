package password

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/auth/application"
)

func TestHashPasswordReturnsRandomArgon2idPHCWithoutPlaintext(t *testing.T) {
	hasher, err := NewArgon2PasswordHasher(1)
	if err != nil {
		t.Fatal(err)
	}
	password := "  รหัสผ่านที่ยาวพอ  "
	first, err := hasher.Hash(context.Background(), password)
	if err != nil {
		t.Fatal(err)
	}
	second, err := hasher.Hash(context.Background(), password)
	if err != nil {
		t.Fatal(err)
	}
	if first == second {
		t.Fatal("password hashes reused the same salt")
	}
	if strings.Contains(first, password) || strings.Contains(second, password) {
		t.Fatal("password hash leaked plaintext")
	}

	parts := strings.Split(first, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" || parts[2] != "v=19" || parts[3] != "m=65536,t=3,p=2" {
		t.Fatalf("unexpected PHC format: %q", first)
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) != 16 {
		t.Fatalf("salt length/error = %d/%v; want 16 bytes", len(salt), err)
	}
	derived, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(derived) != 32 {
		t.Fatalf("hash length/error = %d/%v; want 32 bytes", len(derived), err)
	}

	if _, err := hasher.Hash(context.Background(), "too short"); err == nil {
		t.Fatal("invalid password was hashed")
	}
	matched, err := hasher.Verify(context.Background(), password, first)
	if err != nil || !matched {
		t.Fatalf("matching password result/error = %v/%v", matched, err)
	}
	matched, err = hasher.Verify(context.Background(), "wrong password", first)
	if err != nil || matched {
		t.Fatalf("wrong password result/error = %v/%v", matched, err)
	}
	for _, malformed := range []string{
		"",
		"$argon2i$v=19$m=65536,t=3,p=2$invalid$invalid",
		"$argon2id$v=19$m=1,t=3,p=2$invalid$invalid",
		"$argon2id$v=19$m=65536,t=3,p=2$c2hvcnQ$aGFzaA",
	} {
		if _, err := hasher.Verify(context.Background(), password, malformed); !errors.Is(err, application.ErrInvalidPasswordHash) {
			t.Fatalf("Verify malformed hash error = %v; want application.ErrInvalidPasswordHash", err)
		}
	}
}

func TestArgon2PasswordHasherBoundsConcurrencyAndHonorsCancellation(t *testing.T) {
	hasher, err := NewArgon2PasswordHasher(1)
	if err != nil {
		t.Fatal(err)
	}
	started := make(chan struct{}, 2)
	release := make(chan struct{})
	var active atomic.Int32
	var maximum atomic.Int32
	hasher.derive = func(_ []byte, _ []byte, _ uint32, _ uint32, _ uint8, keyLen uint32) []byte {
		current := active.Add(1)
		if current > maximum.Load() {
			maximum.Store(current)
		}
		started <- struct{}{}
		<-release
		active.Add(-1)
		return make([]byte, keyLen)
	}

	results := make(chan error, 2)
	for i := range 2 {
		go func() {
			var err error
			if i == 0 {
				_, err = hasher.Hash(context.Background(), "password1234")
			} else {
				_, err = hasher.Verify(context.Background(), "password1234", "$argon2id$v=19$m=65536,t=3,p=2$MDEyMzQ1Njc4OWFiY2RlZg$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")
			}
			results <- err
		}()
	}
	<-started
	select {
	case <-started:
		t.Fatal("second password hash started before the first released its slot")
	case <-time.After(50 * time.Millisecond):
	}
	close(release)
	<-started
	for range 2 {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	if maximum.Load() != 1 {
		t.Fatalf("maximum concurrent hashes = %d; want 1", maximum.Load())
	}

	blocked, err := NewArgon2PasswordHasher(1)
	if err != nil {
		t.Fatal(err)
	}
	blocked.slots <- struct{}{}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := blocked.Hash(ctx, "password1234"); !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled waiter error = %v; want context.Canceled", err)
	}
	encoded := "$argon2id$v=19$m=65536,t=3,p=2$MDEyMzQ1Njc4OWFiY2RlZg$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	if _, err := blocked.Verify(ctx, "password1234", encoded); !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled verifier error = %v; want context.Canceled", err)
	}
	if _, err := NewArgon2PasswordHasher(0); !errors.Is(err, application.ErrInvalidHasher) {
		t.Fatalf("invalid hasher error = %v; want application.ErrInvalidHasher", err)
	}
}

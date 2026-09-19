package application

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestNormalizeUsername(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		want    string
		wantErr bool
	}{
		{name: "lowercases valid username", input: "Alice_01", want: "alice_01"},
		{name: "minimum length", input: "a12", want: "a12"},
		{name: "maximum length", input: "a12345678901234567890123456789", want: "a12345678901234567890123456789"},
		{name: "too short", input: "a1", wantErr: true},
		{name: "too long", input: "a123456789012345678901234567890", wantErr: true},
		{name: "must start with a letter", input: "1alice", wantErr: true},
		{name: "rejects punctuation", input: "alice-name", wantErr: true},
		{name: "does not trim input", input: " alice ", wantErr: true},
		{name: "reserved admin", input: "ADMIN", wantErr: true},
		{name: "reserved root", input: "root", wantErr: true},
		{name: "reserved support", input: "Support", wantErr: true},
		{name: "reserved api", input: "api", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := NormalizeUsername(tt.input)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("NormalizeUsername(%q) succeeded; want validation error", tt.input)
				}
				return
			}
			if err != nil {
				t.Fatalf("NormalizeUsername(%q) error = %v", tt.input, err)
			}
			if got != tt.want {
				t.Fatalf("NormalizeUsername(%q) = %q; want %q", tt.input, got, tt.want)
			}
		})
	}
}

func TestNormalizeEmail(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		want    NormalizedEmail
		wantErr bool
	}{
		{
			name:  "trims normalizes NFC and builds lowercase comparison key",
			input: "  Use\u0301r+Budget@Example.COM  ",
			want: NormalizedEmail{
				Value:         "Usér+Budget@Example.COM",
				ComparisonKey: "usér+budget@example.com",
			},
		},
		{
			name:  "preserves provider-specific dots and tags",
			input: "First.Last+finance@example.com",
			want: NormalizedEmail{
				Value:         "First.Last+finance@example.com",
				ComparisonKey: "first.last+finance@example.com",
			},
		},
		{name: "missing at sign", input: "not-an-email", wantErr: true},
		{name: "display address", input: "Alice <alice@example.com>", wantErr: true},
		{name: "empty", input: "", wantErr: true},
		{name: "whitespace only", input: " \t\n", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := NormalizeEmail(tt.input)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("NormalizeEmail(%q) succeeded; want validation error", tt.input)
				}
				return
			}
			if err != nil {
				t.Fatalf("NormalizeEmail(%q) error = %v", tt.input, err)
			}
			if got != tt.want {
				t.Fatalf("NormalizeEmail(%q) = %#v; want %#v", tt.input, got, tt.want)
			}
		})
	}
}

func TestValidatePasswordCountsUnicodeWithoutTrimming(t *testing.T) {
	tests := []struct {
		name     string
		password string
		wantErr  bool
	}{
		{name: "eleven characters", password: strings.Repeat("a", 11), wantErr: true},
		{name: "twelve characters", password: strings.Repeat("a", 12)},
		{name: "one hundred twenty eight characters", password: strings.Repeat("ก", 128)},
		{name: "one hundred twenty nine characters", password: strings.Repeat("ก", 129), wantErr: true},
		{name: "unicode code points", password: strings.Repeat("🔐", 12)},
		{name: "whitespace is preserved", password: strings.Repeat(" ", 12)},
		{name: "leading and trailing whitespace count", password: " password12 "},
		{name: "invalid UTF-8", password: string([]byte{0xff, 0xfe, 0xfd, 0xfc, 0xfb, 0xfa, 0xf9, 0xf8, 0xf7, 0xf6, 0xf5, 0xf4}), wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidatePassword(tt.password)
			if tt.wantErr && err == nil {
				t.Fatal("ValidatePassword succeeded; want validation error")
			}
			if !tt.wantErr && err != nil {
				t.Fatalf("ValidatePassword error = %v", err)
			}
		})
	}
}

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
		if _, err := hasher.Verify(context.Background(), password, malformed); !errors.Is(err, ErrInvalidPasswordHash) {
			t.Fatalf("Verify malformed hash error = %v; want ErrInvalidPasswordHash", err)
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
	for range 2 {
		go func() {
			_, err := hasher.Hash(context.Background(), "password1234")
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
	if _, err := NewArgon2PasswordHasher(0); !errors.Is(err, ErrInvalidHasher) {
		t.Fatalf("invalid hasher error = %v; want ErrInvalidHasher", err)
	}
}

func TestGenerateSessionTokenReturnsRandomSecretAndSHA256Hash(t *testing.T) {
	firstToken, firstHash, err := GenerateSessionToken()
	if err != nil {
		t.Fatal(err)
	}
	secondToken, secondHash, err := GenerateSessionToken()
	if err != nil {
		t.Fatal(err)
	}
	if firstToken == secondToken || firstHash == secondHash {
		t.Fatal("session token generator repeated a secret")
	}
	for _, token := range []string{firstToken, secondToken} {
		decoded, err := base64.RawURLEncoding.DecodeString(token)
		if err != nil || len(decoded) != 32 {
			t.Fatalf("session token entropy/error = %d/%v; want 32 bytes", len(decoded), err)
		}
	}
	if firstHash != HashSessionToken(firstToken) || secondHash != HashSessionToken(secondToken) {
		t.Fatal("generated token hash does not match the public hashing primitive")
	}
	knownHash := HashSessionToken("session-token")
	if got := hex.EncodeToString(knownHash[:]); got != "c101e911469c969171040b50d70543313cf968fdef5bacc780776f8fb399ab36" {
		t.Fatalf("session hash = %s; want known SHA-256 vector", got)
	}
	if strings.Contains(hex.EncodeToString(firstHash[:]), firstToken) {
		t.Fatal("session hash leaked the raw token")
	}
}

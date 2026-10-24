package application

import (
	"strings"
	"testing"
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

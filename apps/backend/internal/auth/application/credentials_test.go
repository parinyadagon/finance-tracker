package application

import "testing"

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

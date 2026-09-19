package application

import (
	"testing"
	"time"
)

func TestCanonicalLoginAccountKeyNormalizesWithoutLeakingIntoPersistence(t *testing.T) {
	if got := CanonicalLoginAccountKey("  USE\u0301R@Example.COM  "); got != "identifier:usér@example.com" {
		t.Fatalf("canonical key = %q", got)
	}
	if got := CanonicalLoginAccountKey("   "); got != "identifier:" {
		t.Fatalf("blank canonical key = %q", got)
	}
}

func TestProgressiveDelayPolicy(t *testing.T) {
	policy, err := NewProgressiveDelayPolicy(250*time.Millisecond, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	want := []time.Duration{0, 250 * time.Millisecond, 500 * time.Millisecond, time.Second, 2 * time.Second, 2 * time.Second}
	for attempts, expected := range want {
		if got := policy.Delay(attempts); got != expected {
			t.Fatalf("Delay(%d) = %s; want %s", attempts, got, expected)
		}
	}
	for _, invalid := range [][2]time.Duration{{0, time.Second}, {time.Second, 0}, {2 * time.Second, time.Second}} {
		if _, err := NewProgressiveDelayPolicy(invalid[0], invalid[1]); err == nil {
			t.Fatalf("accepted invalid delay policy %s/%s", invalid[0], invalid[1])
		}
	}
}

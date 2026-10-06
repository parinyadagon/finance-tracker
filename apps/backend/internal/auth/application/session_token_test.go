package application

import (
	"encoding/base64"
	"encoding/hex"
	"strings"
	"testing"
)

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

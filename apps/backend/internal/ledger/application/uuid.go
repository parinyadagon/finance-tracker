package application

import (
	"encoding/hex"
	"strings"
)

func canonicalUUID(raw string) (string, bool) {
	if len(raw) != 36 || raw[8] != '-' || raw[13] != '-' || raw[18] != '-' || raw[23] != '-' {
		return "", false
	}
	compact := strings.ReplaceAll(raw, "-", "")
	if len(compact) != 32 {
		return "", false
	}
	if _, err := hex.DecodeString(compact); err != nil {
		return "", false
	}
	return strings.ToLower(raw), true
}

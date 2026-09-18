package application

import (
	"errors"
	"regexp"
	"strings"
)

var ErrInvalidUsername = errors.New("invalid username")

var usernamePattern = regexp.MustCompile(`^[a-z][a-z0-9_]{2,29}$`)

var reservedUsernames = map[string]struct{}{
	"admin":   {},
	"root":    {},
	"support": {},
	"api":     {},
}

func NormalizeUsername(raw string) (string, error) {
	username := strings.ToLower(raw)
	if !usernamePattern.MatchString(username) {
		return "", ErrInvalidUsername
	}
	if _, reserved := reservedUsernames[username]; reserved {
		return "", ErrInvalidUsername
	}
	return username, nil
}

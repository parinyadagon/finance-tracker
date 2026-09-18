package application

import (
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

var (
	ErrInvalidUsername = errors.New("invalid username")
	ErrInvalidEmail    = errors.New("invalid email")
	ErrInvalidPassword = errors.New("invalid password")
)

var usernamePattern = regexp.MustCompile(`^[a-z][a-z0-9_]{2,29}$`)

func NormalizeUsername(raw string) (string, error) {
	username := strings.ToLower(raw)
	if !usernamePattern.MatchString(username) {
		return "", ErrInvalidUsername
	}
	if reservedUsername(username) {
		return "", ErrInvalidUsername
	}
	return username, nil
}

func reservedUsername(username string) bool {
	switch username {
	case "admin", "root", "support", "api":
		return true
	default:
		return false
	}
}

type NormalizedEmail struct {
	Value         string
	ComparisonKey string
}

func NormalizeEmail(raw string) (NormalizedEmail, error) {
	email := norm.NFC.String(strings.TrimSpace(raw))
	if email == "" {
		return NormalizedEmail{}, ErrInvalidEmail
	}
	return NormalizedEmail{
		Value:         email,
		ComparisonKey: strings.ToLower(email),
	}, nil
}

func ValidatePassword(password string) error {
	if !utf8.ValidString(password) {
		return ErrInvalidPassword
	}
	length := utf8.RuneCountInString(password)
	if length < 12 || length > 128 {
		return ErrInvalidPassword
	}
	return nil
}

package domain

import "strings"

type UserID string
type AccountID string
type CategoryID string
type TransactionID string

func NewTransactionID(raw string) (TransactionID, error) {
	if !validID(raw) {
		return "", ErrInvalidID
	}
	return TransactionID(raw), nil
}

func NewUserID(raw string) (UserID, error) {
	if !validID(raw) {
		return "", ErrInvalidID
	}
	return UserID(raw), nil
}

func NewAccountID(raw string) (AccountID, error) {
	if !validID(raw) {
		return "", ErrInvalidID
	}
	return AccountID(raw), nil
}

func NewCategoryID(raw string) (CategoryID, error) {
	if !validID(raw) {
		return "", ErrInvalidID
	}
	return CategoryID(raw), nil
}

func validID(raw string) bool {
	return raw != "" && strings.TrimSpace(raw) == raw
}

type Version int32

const InitialVersion Version = 1

func NewVersion(value int32) (Version, error) {
	if value < int32(InitialVersion) {
		return 0, ErrInvalidVersion
	}
	return Version(value), nil
}

func (v Version) Valid() bool {
	return v >= InitialVersion
}

package domain

import (
	"strings"
	"unicode/utf8"

	"golang.org/x/text/cases"
	"golang.org/x/text/unicode/norm"
)

type AccountName struct {
	value         string
	comparisonKey string
}

func NewAccountName(raw string) (AccountName, error) {
	value, key, err := normalizeName(raw, 80, ErrInvalidAccountName)
	if err != nil {
		return AccountName{}, err
	}
	return AccountName{value: value, comparisonKey: key}, nil
}

func (n AccountName) Value() string         { return n.value }
func (n AccountName) ComparisonKey() string { return n.comparisonKey }
func (n AccountName) Valid() bool           { return n.value != "" && n.comparisonKey != "" }

type CategoryName struct {
	value         string
	comparisonKey string
}

func NewCategoryName(raw string) (CategoryName, error) {
	value, key, err := normalizeName(raw, 50, ErrInvalidCategoryName)
	if err != nil {
		return CategoryName{}, err
	}
	return CategoryName{value: value, comparisonKey: key}, nil
}

func (n CategoryName) Value() string         { return n.value }
func (n CategoryName) ComparisonKey() string { return n.comparisonKey }
func (n CategoryName) Valid() bool           { return n.value != "" && n.comparisonKey != "" }

func normalizeName(raw string, maxLength int, invalid error) (string, string, error) {
	if !utf8.ValidString(raw) || strings.IndexByte(raw, 0) >= 0 {
		return "", "", invalid
	}
	value := norm.NFC.String(strings.TrimSpace(raw))
	length := utf8.RuneCountInString(value)
	if length < 1 || length > maxLength {
		return "", "", invalid
	}
	key := norm.NFC.String(cases.Fold().String(value))
	if key == "" {
		return "", "", invalid
	}
	return value, key, nil
}

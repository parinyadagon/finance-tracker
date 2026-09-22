package domain

import (
	"fmt"
	"time"
)

// LocalDate represents a calendar date without a time or timezone.
type LocalDate struct {
	year  int
	month time.Month
	day   int
}

func NewLocalDate(year int, month time.Month, day int) (LocalDate, error) {
	if year < 1 || year > 9999 || month < time.January || month > time.December || day < 1 {
		return LocalDate{}, ErrInvalidTrackingStartDate
	}
	date := time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
	if date.Year() != year || date.Month() != month || date.Day() != day {
		return LocalDate{}, ErrInvalidTrackingStartDate
	}
	return LocalDate{year: year, month: month, day: day}, nil
}

func (d LocalDate) Year() int         { return d.year }
func (d LocalDate) Month() time.Month { return d.month }
func (d LocalDate) Day() int          { return d.day }
func (d LocalDate) String() string    { return fmt.Sprintf("%04d-%02d-%02d", d.year, d.month, d.day) }
func (d LocalDate) Valid() bool       { _, err := NewLocalDate(d.year, d.month, d.day); return err == nil }

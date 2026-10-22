package postgres

import (
	"database/sql"
	"time"
)

func editNullableTime(v sql.NullTime) *time.Time {
	if v.Valid {
		return &v.Time
	}
	return nil
}

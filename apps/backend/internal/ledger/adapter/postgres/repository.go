package postgres

import (
	"github.com/jmoiron/sqlx"
)

type ledgerTransaction struct {
	tx *sqlx.Tx
}

type Repository struct {
	db *sqlx.DB
}

func NewRepository(db *sqlx.DB) *Repository {
	return &Repository{db: db}
}

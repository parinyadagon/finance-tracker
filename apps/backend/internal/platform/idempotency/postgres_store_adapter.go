package idempotency

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

type DBTX interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}

type PostgresStore struct{ tx DBTX }

func NewPostgresStore(tx DBTX) *PostgresStore { return &PostgresStore{tx: tx} }

// Claim waits for an uncommitted conflicting scope. No pre-read can safely claim it.
func (s *PostgresStore) Claim(ctx context.Context, r Request) (bool, error) {
	var claimed bool
	err := s.tx.QueryRowContext(ctx, `INSERT INTO idempotency_records
  (user_id,operation,idempotency_key,request_hash,expires_at)
  VALUES ($1,$2,$3,$4,now()+interval '24 hours')
  ON CONFLICT (user_id,operation,idempotency_key) DO NOTHING RETURNING true`, r.UserID, r.Operation, r.Key, r.Hash[:]).Scan(&claimed)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, diagnostics.Failure(diagnostics.IdempotencyClaim, err)
	}
	return claimed, nil
}

// Read must be a fresh statement after Claim, so READ COMMITTED sees the winner.
func (s *PostgresStore) Read(ctx context.Context, r Request) (Record, error) {
	var hash, metadata []byte
	var resource sql.NullString
	err := s.tx.QueryRowContext(ctx, `SELECT request_hash,resource_id::text,response_metadata FROM idempotency_records
  WHERE user_id=$1 AND operation=$2 AND idempotency_key=$3`, r.UserID, r.Operation, r.Key).Scan(&hash, &resource, &metadata)
	if errors.Is(err, sql.ErrNoRows) {
		return Record{}, diagnostics.Failure(diagnostics.IdempotencyReplayUnavailable, err)
	}
	if err != nil {
		return Record{}, diagnostics.Failure(diagnostics.IdempotencyRead, err)
	}
	if len(hash) != 32 {
		return Record{}, diagnostics.Failure(diagnostics.IdempotencyReplayState, nil)
	}
	record := Record{Metadata: metadata}
	if resource.Valid {
		record.ResourceID = &resource.String
	}
	copy(record.Hash[:], hash)
	return record, nil
}

func (s *PostgresStore) Complete(ctx context.Context, r Request, record Record) error {
	var metadata map[string]json.RawMessage
	if err := json.Unmarshal(record.Metadata, &metadata); err != nil || len(metadata) == 0 {
		return diagnostics.Failure(diagnostics.IdempotencyCompleteInvariant, nil)
	}
	result, err := s.tx.ExecContext(ctx, `UPDATE idempotency_records SET resource_id=$5,response_metadata=$6::jsonb,
  expires_at=GREATEST(expires_at,clock_timestamp()+interval '24 hours')
  WHERE user_id=$1 AND operation=$2 AND idempotency_key=$3 AND request_hash=$4 AND resource_id IS NULL AND response_metadata='{}'::jsonb`,
		r.UserID, r.Operation, r.Key, r.Hash[:], record.ResourceID, string(record.Metadata))
	if err != nil {
		return diagnostics.Failure(diagnostics.IdempotencyComplete, err)
	}
	count, err := result.RowsAffected()
	if err != nil {
		return diagnostics.Failure(diagnostics.IdempotencyCompleteRowsAffected, err)
	}
	if count != 1 {
		return diagnostics.Failure(diagnostics.IdempotencyCompleteInvariant, nil)
	}
	return nil
}

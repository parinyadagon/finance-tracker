-- +goose Up
CREATE INDEX transactions_user_undo_token_idx
    ON transactions (user_id, undo_token_hash) WHERE deleted_at IS NOT NULL;

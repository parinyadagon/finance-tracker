-- +goose Up
-- Match the complete stable ordering in both forward and backward scans.
DROP INDEX transactions_user_occurred_at_idx;
CREATE INDEX transactions_user_occurred_at_idx
    ON transactions (user_id, occurred_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX transactions_user_amount_idx
    ON transactions (user_id, amount_minor DESC, occurred_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX transactions_user_type_occurred_at_idx
    ON transactions (user_id, type, occurred_at DESC, id DESC) WHERE deleted_at IS NULL;

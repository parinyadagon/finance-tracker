-- +goose Up
CREATE TABLE transactions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    type text NOT NULL,
    amount_minor bigint NOT NULL,
    source_account_id uuid,
    destination_account_id uuid,
    category_id uuid,
    note text,
    occurred_at timestamptz NOT NULL,
    deleted_at timestamptz,
    undo_expires_at timestamptz,
    undo_token_hash bytea,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT transactions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT transactions_source_account_fkey
        FOREIGN KEY (user_id, source_account_id) REFERENCES accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT transactions_destination_account_fkey
        FOREIGN KEY (user_id, destination_account_id) REFERENCES accounts(user_id, id) ON DELETE RESTRICT,
    CONSTRAINT transactions_category_type_fkey
        FOREIGN KEY (user_id, category_id, type) REFERENCES categories(user_id, id, type) ON DELETE RESTRICT,
    CONSTRAINT transactions_type_check CHECK (type IN ('income', 'expense', 'transfer', 'adjustment')),
    CONSTRAINT transactions_amount_check CHECK (amount_minor BETWEEN 1 AND 99999999999999),
    CONSTRAINT transactions_version_check CHECK (version >= 1),
    CONSTRAINT transactions_note_check CHECK (note IS NULL OR
        (char_length(note) <= 500 AND btrim(note, E' \t\n\r\f' || chr(11)) <> '')),
    CONSTRAINT transactions_shape_check CHECK (
        (type = 'income' AND source_account_id IS NULL AND destination_account_id IS NOT NULL AND category_id IS NOT NULL)
        OR (type = 'expense' AND source_account_id IS NOT NULL AND destination_account_id IS NULL AND category_id IS NOT NULL)
        OR (type = 'transfer' AND source_account_id IS NOT NULL AND destination_account_id IS NOT NULL
            AND source_account_id <> destination_account_id AND category_id IS NULL)
        OR (type = 'adjustment' AND category_id IS NULL AND note IS NOT NULL
            AND ((source_account_id IS NULL AND destination_account_id IS NOT NULL)
                OR (source_account_id IS NOT NULL AND destination_account_id IS NULL)))
    ),
    CONSTRAINT transactions_undo_state_check CHECK (
        (deleted_at IS NULL AND undo_expires_at IS NULL AND undo_token_hash IS NULL)
        OR (deleted_at IS NOT NULL AND undo_expires_at IS NOT NULL AND undo_token_hash IS NOT NULL
            AND undo_expires_at > deleted_at AND octet_length(undo_token_hash) = 32)
    )
);

CREATE INDEX transactions_user_occurred_at_idx
    ON transactions (user_id, occurred_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX transactions_source_balance_idx
    ON transactions (user_id, source_account_id, occurred_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX transactions_destination_balance_idx
    ON transactions (user_id, destination_account_id, occurred_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX transactions_category_occurred_at_idx
    ON transactions (user_id, category_id, occurred_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX transactions_undo_expires_at_idx
    ON transactions (undo_expires_at) WHERE deleted_at IS NOT NULL;

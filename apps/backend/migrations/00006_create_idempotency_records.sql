-- +goose Up
CREATE TABLE idempotency_records (
    user_id uuid NOT NULL,
    operation text NOT NULL,
    idempotency_key varchar(128) NOT NULL,
    request_hash bytea NOT NULL,
    resource_id uuid,
    response_metadata jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (user_id, operation, idempotency_key),
    CONSTRAINT idempotency_records_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT idempotency_records_key_check
        CHECK (char_length(idempotency_key) BETWEEN 16 AND 128 AND idempotency_key ~ '^[A-Za-z0-9._~:-]+$'),
    CONSTRAINT idempotency_records_request_hash_check CHECK (octet_length(request_hash) = 32),
    CONSTRAINT idempotency_records_metadata_object_check CHECK (jsonb_typeof(response_metadata) = 'object'),
    CONSTRAINT idempotency_records_retention_check CHECK (expires_at >= created_at + interval '24 hours')
);

CREATE INDEX idempotency_records_expires_at_idx ON idempotency_records (expires_at);

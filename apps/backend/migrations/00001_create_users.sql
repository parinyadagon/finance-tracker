-- +goose Up
CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username varchar(30) NOT NULL,
    email text NOT NULL,
    email_normalized text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_username_format_check
        CHECK (username = lower(username) AND username ~ '^[a-z][a-z0-9_]{2,29}$'),
    CONSTRAINT users_username_reserved_check
        CHECK (username NOT IN ('admin', 'root', 'support', 'api')),
    CONSTRAINT users_username_key UNIQUE (username),
    CONSTRAINT users_email_trimmed_check CHECK (email = btrim(email) AND email <> ''),
    CONSTRAINT users_email_normalized_check
        CHECK (email_normalized = lower(btrim(email_normalized)) AND email_normalized <> ''),
    CONSTRAINT users_email_normalized_key UNIQUE (email_normalized),
    CONSTRAINT users_password_hash_check CHECK (btrim(password_hash) <> '')
);

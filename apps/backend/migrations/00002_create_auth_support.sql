-- +goose Up
CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    CONSTRAINT sessions_token_hash_length_check CHECK (octet_length(token_hash) = 32),
    CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT sessions_last_seen_time_check CHECK (last_seen_at >= created_at),
    CONSTRAINT sessions_expiry_time_check CHECK (expires_at > created_at AND expires_at >= last_seen_at)
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE security_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid,
    event_type text NOT NULL,
    outcome text NOT NULL,
    request_id text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT security_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT security_events_type_check CHECK (event_type IN ('signup', 'login', 'logout', 'password_change')),
    CONSTRAINT security_events_outcome_check CHECK (outcome IN ('success', 'failure', 'rate_limited')),
    CONSTRAINT security_events_request_id_check CHECK (btrim(request_id) <> ''),
    CONSTRAINT security_events_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX security_events_user_id_occurred_at_idx ON security_events (user_id, occurred_at DESC);
CREATE INDEX security_events_occurred_at_idx ON security_events (occurred_at);

CREATE TABLE auth_rate_limit_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    scope text NOT NULL,
    key_hash bytea NOT NULL,
    outcome text NOT NULL,
    request_id text NOT NULL,
    attempted_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    CONSTRAINT auth_rate_limit_attempts_scope_check
        CHECK (scope IN ('signup_ip', 'login_ip', 'login_account')),
    CONSTRAINT auth_rate_limit_attempts_key_hash_length_check CHECK (octet_length(key_hash) = 32),
    CONSTRAINT auth_rate_limit_attempts_outcome_check CHECK (outcome IN ('pending', 'success', 'failure')),
    CONSTRAINT auth_rate_limit_attempts_request_id_check CHECK (btrim(request_id) <> ''),
    CONSTRAINT auth_rate_limit_attempts_expiry_time_check CHECK (expires_at > attempted_at)
);

CREATE INDEX auth_rate_limit_attempts_lookup_idx
    ON auth_rate_limit_attempts (scope, key_hash, attempted_at DESC);
CREATE INDEX auth_rate_limit_attempts_expires_at_idx ON auth_rate_limit_attempts (expires_at);

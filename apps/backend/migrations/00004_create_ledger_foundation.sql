-- +goose Up
CREATE TABLE accounts (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    name text NOT NULL,
    name_normalized text NOT NULL,
    type text NOT NULL,
    opening_balance_minor bigint NOT NULL,
    tracking_start_date date NOT NULL,
    first_used_at timestamptz,
    archived_at timestamptz,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT accounts_user_id_id_key UNIQUE (user_id, id),
    CONSTRAINT accounts_name_check
        CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
    CONSTRAINT accounts_name_normalized_check
        CHECK (name_normalized = btrim(name_normalized) AND name_normalized <> ''),
    CONSTRAINT accounts_type_check CHECK (type IN ('cash', 'bank', 'e_wallet')),
    CONSTRAINT accounts_version_check CHECK (version >= 1)
);

CREATE UNIQUE INDEX accounts_active_name_key
    ON accounts (user_id, name_normalized)
    WHERE archived_at IS NULL;

CREATE TABLE categories (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    type text NOT NULL,
    name text NOT NULL,
    name_normalized text NOT NULL,
    color text NOT NULL,
    icon text NOT NULL,
    is_system_default boolean NOT NULL,
    first_used_at timestamptz,
    archived_at timestamptz,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT categories_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT categories_user_id_id_key UNIQUE (user_id, id),
    CONSTRAINT categories_user_id_id_type_key UNIQUE (user_id, id, type),
    CONSTRAINT categories_type_check CHECK (type IN ('income', 'expense')),
    CONSTRAINT categories_name_check
        CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 50),
    CONSTRAINT categories_name_normalized_check
        CHECK (name_normalized = btrim(name_normalized) AND name_normalized <> ''),
    CONSTRAINT categories_color_check CHECK (color = btrim(color) AND color <> ''),
    CONSTRAINT categories_icon_check CHECK (icon = btrim(icon) AND icon <> ''),
    CONSTRAINT categories_version_check CHECK (version >= 1)
);

CREATE UNIQUE INDEX categories_active_type_name_key
    ON categories (user_id, type, name_normalized)
    WHERE archived_at IS NULL;

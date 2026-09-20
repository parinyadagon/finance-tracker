-- +goose Up
ALTER TABLE security_events
    DROP CONSTRAINT security_events_type_check;

ALTER TABLE security_events
    ADD CONSTRAINT security_events_type_check
    CHECK (event_type IN ('signup', 'login', 'logout', 'password_change'));

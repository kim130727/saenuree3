-- Apply once with an owner connection. The Worker receives only studio_pilot_api.
CREATE SCHEMA studio_pilot;
CREATE SEQUENCE studio_pilot.run_ids AS integer;
CREATE TABLE studio_pilot.tasks (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slot smallint UNIQUE CHECK (slot BETWEEN 1 AND 60),
    creator text NOT NULL,
    spec jsonb NOT NULL,
    revision integer NOT NULL DEFAULT 1,
    run_id integer UNIQUE,
    participant text,
    provider text,
    base_sha text,
    expires_at timestamptz,
    pr_url text,
    CHECK (participant IS NULL OR (run_id IS NOT NULL AND expires_at IS NOT NULL))
);
CREATE UNIQUE INDEX one_reservation ON studio_pilot.tasks (participant)
    WHERE participant IS NOT NULL AND pr_url IS NULL AND slot IS NOT NULL;
REVOKE ALL ON SCHEMA studio_pilot FROM PUBLIC;
GRANT USAGE ON SCHEMA studio_pilot TO studio_pilot_api;
GRANT SELECT, INSERT, UPDATE ON studio_pilot.tasks TO studio_pilot_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA studio_pilot TO studio_pilot_api;

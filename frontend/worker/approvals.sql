-- One-time migration for the public pilot only.
CREATE TABLE studio_pilot.reviewers (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    identity_hash text UNIQUE NOT NULL,
    last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE studio_pilot.approvals (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author integer NOT NULL REFERENCES studio_pilot.reviewers(id),
    request_id uuid NOT NULL,
    title varchar(160) NOT NULL,
    body varchar(4000) NOT NULL,
    line jsonb NOT NULL,
    decisions jsonb NOT NULL DEFAULT '[]',
    status text NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','COMPLETED','REJECTED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(author, request_id)
);
CREATE INDEX approval_author ON studio_pilot.approvals(author);
GRANT SELECT, INSERT, UPDATE(last_seen) ON studio_pilot.reviewers TO studio_pilot_api;
GRANT SELECT, INSERT, UPDATE(decisions,status,updated_at) ON studio_pilot.approvals TO studio_pilot_api;
GRANT USAGE ON studio_pilot.reviewers_id_seq, studio_pilot.approvals_id_seq TO studio_pilot_api;

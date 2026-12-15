-- Apply as the database owner, never as the public demo role.
CREATE SCHEMA ea;
REVOKE ALL ON SCHEMA ea FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA ea REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA ea;
INSERT INTO public.auth_group(name) VALUES ('CHAIR') ON CONFLICT DO NOTHING;

CREATE TABLE ea.sessions (
  digest text PRIMARY KEY, member integer NOT NULL REFERENCES public.auth_user ON DELETE CASCADE,
  expires timestamptz NOT NULL DEFAULT now()+interval '8 hours'
);
CREATE INDEX ON ea.sessions(member);
CREATE TABLE ea.revisions (
  document bigint PRIMARY KEY REFERENCES public.approvals_document ON DELETE CASCADE,
  rev integer NOT NULL DEFAULT 1
);
CREATE TABLE ea.requests (
  member integer NOT NULL REFERENCES public.auth_user, req uuid NOT NULL,
  document bigint NOT NULL REFERENCES public.approvals_document, PRIMARY KEY(member,req)
);
CREATE TABLE ea.history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document bigint NOT NULL REFERENCES public.approvals_document ON DELETE CASCADE,
  actor integer NOT NULL REFERENCES public.auth_user,
  action text NOT NULL, note text NOT NULL DEFAULT '', stamp timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ea.history(document);
CREATE TABLE ea.uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id integer NOT NULL REFERENCES public.auth_user, filename text NOT NULL,
  bytes integer NOT NULL CHECK(bytes BETWEEN 0 AND 5242880),
  attachment bigint UNIQUE REFERENCES public.approvals_attachment ON DELETE CASCADE,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ea.parts (
  upload uuid REFERENCES ea.uploads ON DELETE CASCADE, part integer NOT NULL,
  payload bytea NOT NULL, PRIMARY KEY(upload,part)
);
CREATE TABLE ea.admin_log (
  actor integer REFERENCES public.auth_user, target integer REFERENCES public.auth_user,
  appointed boolean, stamp timestamptz NOT NULL DEFAULT now()
);

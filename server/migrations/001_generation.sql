-- Shared operational tables: no tenant_id, so quota admission stays in one shared transaction.
CREATE TABLE IF NOT EXISTS generation_quotas (
  identity_hash text NOT NULL,
  usage_day date NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (identity_hash, usage_day)
);

CREATE TABLE IF NOT EXISTS generation_requests (
  identity_hash text NOT NULL,
  usage_day date NOT NULL,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  state text NOT NULL CHECK (state IN ('generating', 'ready')),
  result jsonb,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (identity_hash, usage_day, request_id),
  FOREIGN KEY (identity_hash, usage_day)
    REFERENCES generation_quotas (identity_hash, usage_day) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS generation_quotas_expiry ON generation_quotas (expires_at);

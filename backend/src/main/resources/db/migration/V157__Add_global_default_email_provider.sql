ALTER TABLE email_provider_v2
    ADD COLUMN IF NOT EXISTS global_default_provider BOOLEAN NOT NULL DEFAULT FALSE;

-- Apply explicitly, like 0002–0008 (the Drizzle journal predates those scripts).
CREATE TABLE IF NOT EXISTS email_briefing_deliveries (
  id serial PRIMARY KEY,
  ledger_id integer NOT NULL REFERENCES ledgers(id),
  briefing_date date NOT NULL,
  payload text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0,
  updated_at timestamp NOT NULL DEFAULT now(),
  sent_at timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS email_briefing_ledger_date ON email_briefing_deliveries(ledger_id, briefing_date);
ALTER TABLE email_briefing_deliveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS email_briefings_default_ledger_only ON email_briefing_deliveries;
CREATE POLICY email_briefings_default_ledger_only ON email_briefing_deliveries
 FOR ALL USING (ledger_id = (SELECT id FROM ledgers WHERE is_default = true LIMIT 1))
 WITH CHECK (ledger_id = (SELECT id FROM ledgers WHERE is_default = true LIMIT 1));
-- Retire registered browser subscriptions without deleting delivery history.
UPDATE push_subscriptions SET enabled = false, updated_at = now() WHERE enabled = true;

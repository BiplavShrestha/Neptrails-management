-- A rejected Discovery leaves the active phase counts but remains available
-- for an audited return to any current workflow phase. Historical rows are untouched.
ALTER TYPE "DiscoveryStatus" ADD VALUE 'REJECTED';

CREATE OR REPLACE FUNCTION "enforce_current_discovery_workflow"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status NOT IN ('DISCOVERED', 'VERIFICATION_CONTACT', 'OWNERSHIP_CLAIM', 'MAKING_BOOKABLE', 'REJECTED') THEN
      RAISE EXCEPTION 'New Discovery statuses must use the current workflow';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

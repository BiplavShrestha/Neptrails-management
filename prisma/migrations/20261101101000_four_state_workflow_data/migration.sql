-- Run after the enum/schema migration has committed, with application writes stopped.
-- No legacy enum values, histories, Contact Logs or source data are deleted.
BEGIN;
LOCK TABLE "Discovery" IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO "DiscoveryWorkflowMigration" ("discoveryId", "originalStatus", "state", "version", "migratedAt")
SELECT id, status,
  CASE
    WHEN status IN ('REMOVED', 'INVALID', 'DUPLICATE') THEN 'EXCLUDED'
    WHEN status IN ('DISCOVERED', 'VERIFIED', 'CONTACTED', 'OWNERSHIP_REQUESTED', 'OWNERSHIP_TAKEN', 'BOOKABLE') THEN 'AUTOMATIC'
    ELSE 'PENDING'
  END::"WorkflowMigrationState", 0, CURRENT_TIMESTAMP
FROM "Discovery"
WHERE status NOT IN ('VERIFICATION_CONTACT', 'OWNERSHIP_CLAIM', 'MAKING_BOOKABLE');

INSERT INTO "DiscoveryWorkflowMigrationDecision"
  (id, "discoveryId", version, action, "previousStatus", "newStatus", reason, "decidedAt")
SELECT gen_random_uuid(), "discoveryId", 0, 'AUTOMATIC', "originalStatus",
  CASE
    WHEN "originalStatus" = 'DISCOVERED' THEN 'DISCOVERED'
    WHEN "originalStatus" IN ('VERIFIED', 'CONTACTED') THEN 'VERIFICATION_CONTACT'
    WHEN "originalStatus" IN ('OWNERSHIP_REQUESTED', 'OWNERSHIP_TAKEN') THEN 'OWNERSHIP_CLAIM'
    WHEN "originalStatus" = 'BOOKABLE' THEN 'MAKING_BOOKABLE'
  END::"DiscoveryStatus",
  'Task 1 automatic mapping. Original classification is preserved in the migration record.', CURRENT_TIMESTAMP
FROM "DiscoveryWorkflowMigration" WHERE state = 'AUTOMATIC';

-- Only actual changes produce a new status-history event. Previous history is untouched.
INSERT INTO "DiscoveryStatusHistory" (id, "discoveryId", "previousStatus", "newStatus", reason, "changedAt")
SELECT gen_random_uuid(), "discoveryId", "previousStatus", "newStatus", reason, "decidedAt"
FROM "DiscoveryWorkflowMigrationDecision"
WHERE action = 'AUTOMATIC' AND "previousStatus" <> "newStatus";

INSERT INTO "AuditLog" (id, action, "entityType", "entityId", "oldValue", "newValue", metadata, "createdAt")
SELECT gen_random_uuid(), 'DISCOVERY_MIGRATION_AUTOMATIC', 'Discovery', "discoveryId"::text,
  jsonb_build_object('status', "previousStatus"), jsonb_build_object('status', "newStatus"),
  jsonb_build_object('decisionId', id, 'source', 'task-1-workflow-migration'), "decidedAt"
FROM "DiscoveryWorkflowMigrationDecision" WHERE action = 'AUTOMATIC';

UPDATE "Discovery" d SET status = decision."newStatus", "updatedAt" = CURRENT_TIMESTAMP
FROM "DiscoveryWorkflowMigrationDecision" decision
WHERE d.id = decision."discoveryId" AND decision.action = 'AUTOMATIC'
  AND d.status <> decision."newStatus";

-- New records and subsequent status changes must use the four-state workflow.
-- Existing pending/excluded records retain their original status until reviewed.
CREATE FUNCTION "enforce_current_discovery_workflow"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status NOT IN ('DISCOVERED', 'VERIFICATION_CONTACT', 'OWNERSHIP_CLAIM', 'MAKING_BOOKABLE') THEN
      RAISE EXCEPTION 'New Discovery statuses must use the four-state workflow';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Discovery_current_workflow"
BEFORE INSERT OR UPDATE OF status ON "Discovery"
FOR EACH ROW EXECUTE FUNCTION "enforce_current_discovery_workflow"();
COMMIT;

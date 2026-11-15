-- Preserve the exact number used for a Contact Log attempt and a normalized
-- comparison key for factual attempt-versus-unique-number dashboard counts.
-- Existing historical rows remain unchanged and are not guessed or backfilled.
ALTER TABLE "ContactLog"
ADD COLUMN "contactNumber" TEXT,
ADD COLUMN "contactNumberKey" TEXT;

CREATE INDEX "ContactLog_contactNumberKey_idx"
ON "ContactLog"("contactNumberKey");

CREATE INDEX "ContactLog_attemptState_contactNumberKey_idx"
ON "ContactLog"("attemptState", "contactNumberKey");

CREATE INDEX "ContactLog_outcome_contactNumberKey_idx"
ON "ContactLog"("outcome", "contactNumberKey");

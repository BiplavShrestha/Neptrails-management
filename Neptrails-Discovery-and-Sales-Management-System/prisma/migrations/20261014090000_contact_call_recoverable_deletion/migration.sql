-- Preserve existing recordings and history; deletion is recoverable metadata only.
ALTER TABLE "ContactCall"
ADD COLUMN "deletedAt" TIMESTAMP(3),
ADD COLUMN "deletedById" UUID,
ADD COLUMN "purgeAfter" TIMESTAMP(3);

CREATE INDEX "ContactCall_deletedAt_idx" ON "ContactCall"("deletedAt");

ALTER TABLE "ContactCall" ADD CONSTRAINT "ContactCall_deletedById_fkey"
FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

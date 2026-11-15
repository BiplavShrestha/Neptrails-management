-- Four manually maintained phone contact slots. The original phone source field
-- remains intact. NULL uses that source value as the initial Primary suggestion.
ALTER TABLE "Discovery" ADD COLUMN "phoneContacts" JSONB;

-- Make Task 3 Area administration usable on existing installations without
-- rerunning the full seed or changing any custom role assignments.
INSERT INTO "Permission" ("id", "key", "description", "createdAt", "updatedAt")
VALUES (
  gen_random_uuid(),
  'AREA_ADMIN',
  'Review, merge, archive, restore and link Discovery Areas.',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO UPDATE
SET "description" = EXCLUDED."description",
    "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "createdAt")
SELECT gen_random_uuid(), role."id", permission."id", CURRENT_TIMESTAMP
FROM "Role" AS role
CROSS JOIN "Permission" AS permission
WHERE role."name" IN ('SUPER_ADMIN', 'ADMIN')
  AND permission."key" = 'AREA_ADMIN'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

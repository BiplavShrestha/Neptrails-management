import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const permissions = [
  ["DISCOVERY_VIEW", "View Discovery records."],
  ["DISCOVERY_CREATE", "Create Discovery records."],
  ["DISCOVERY_EDIT", "Edit Discovery records."],
  ["DISCOVERY_DELETE", "Soft-delete eligible Discovery records."],
  ["DISCOVERY_RESTORE", "Restore eligible deleted Discovery records."],
  ["DISCOVERY_STATUS_CHANGE", "Change Discovery workflow status."],

  ["TYPE_VIEW", "View Discovery Types."],
  ["TYPE_CREATE", "Create Discovery Types."],
  ["TYPE_EDIT", "Edit Discovery Types."],
  ["TYPE_DISABLE", "Activate or deactivate Discovery Types."],

  ["AREA_VIEW", "View Discovery Areas."],
  ["AREA_CREATE", "Create Discovery Areas."],
  ["AREA_EDIT", "Edit Discovery Areas and hierarchy."],
  ["AREA_DISABLE", "Activate or deactivate Discovery Areas."],
  ["AREA_ADMIN", "Review, merge, archive, restore and link Discovery Areas."],

  ["SOURCE_VIEW", "View Discovery Sources."],
  ["SOURCE_CREATE", "Create Discovery Sources."],
  ["SOURCE_EDIT", "Edit Discovery Sources."],

  ["CONTACT_VIEW", "View Contact Logs."],
  ["CONTACT_CREATE", "Create Contact Logs."],
  ["CONTACT_EDIT", "Correct permitted Contact Log information."],
  ["CONTACT_DELETE", "Exceptional Contact Log deletion capability."],

  ["TASK_VIEW", "View Discovery Tasks."],
  ["TASK_CREATE", "Create Discovery Tasks."],
  ["TASK_EDIT", "Edit Discovery Tasks."],
  ["TASK_ASSIGN", "Assign Discovery Tasks."],
  ["TASK_COMPLETE", "Complete Discovery Tasks."],
  ["TASK_CANCEL", "Cancel Discovery Tasks."],
  ["TASK_DELETE", "Soft-delete eligible Discovery Tasks."],

  ["VERIFICATION_VIEW", "View verification history."],
  ["VERIFICATION_CREATE", "Create verification events."],
  ["VERIFICATION_EDIT", "Correct permitted verification information."],

  ["CLAIM_VIEW", "View ownership claims."],
  ["CLAIM_CREATE", "Create ownership claims."],
  ["CLAIM_APPROVE", "Approve ownership claims."],
  ["CLAIM_REJECT", "Reject ownership claims."],

  ["DISCOVERY_INTERNAL_NOTE_VIEW", "View internal Discovery notes."],
  ["DISCOVERY_INTERNAL_NOTE_CREATE", "Create internal Discovery notes."],
  ["DISCOVERY_INTERNAL_NOTE_EDIT", "Edit internal Discovery notes."],
  ["DISCOVERY_INTERNAL_NOTE_DELETE", "Soft-delete eligible internal Discovery notes."],

  ["USER_VIEW", "View internal Users."],
  ["USER_CREATE", "Create internal Users."],
  ["USER_EDIT", "Edit permitted User information."],
  ["USER_DISABLE", "Disable or re-enable User accounts."],
  ["USER_PASSWORD_RESET", "Reset another User's password."],

  ["ROLE_MANAGE", "Manage Roles, assignments, and Role permissions."],

  ["CUSTOM_TABLE_VIEW", "View Custom Tables."],
  ["CUSTOM_TABLE_CREATE", "Create Custom Tables."],
  ["CUSTOM_TABLE_EDIT", "Edit Custom Table metadata."],
  ["CUSTOM_TABLE_DELETE", "Soft-delete Custom Tables."],

  ["CUSTOM_FIELD_VIEW", "View Custom Fields."],
  ["CUSTOM_FIELD_CREATE", "Create Custom Fields."],
  ["CUSTOM_FIELD_EDIT", "Edit Custom Fields."],
  ["CUSTOM_FIELD_DELETE", "Soft-delete Custom Fields."],

  ["CUSTOM_RECORD_VIEW", "View Custom Records."],
  ["CUSTOM_RECORD_CREATE", "Create Custom Records."],
  ["CUSTOM_RECORD_EDIT", "Edit Custom Records."],
  ["CUSTOM_RECORD_DELETE", "Soft-delete Custom Records."],

  ["CUSTOM_RELATION_VIEW", "View Custom Relations."],
  ["CUSTOM_RELATION_CREATE", "Create Custom Relations."],
  ["CUSTOM_RELATION_EDIT", "Edit Custom Relations."],
  ["CUSTOM_RELATION_DELETE", "Soft-delete Custom Relations."],

  ["DELETED_ITEMS_VIEW", "View recoverable Deleted Items."],
  ["DELETED_ITEMS_RESTORE", "Restore eligible deleted items."],

  ["IMPORT_DATA", "Import approved data."],
  ["EXPORT_DATA", "Export approved data."],

  ["ANALYTICS_VIEW", "View general analytics."],
  ["ANALYTICS_STAFF_VIEW", "View staff-specific operational analytics."],

  ["AUDIT_VIEW", "View Audit Log information."],
] as const;

const roles = [
  ["SUPER_ADMIN", "Full system administration and security control."],
  ["ADMIN", "General application administration."],
  ["DISCOVERY_MANAGER", "Manage Discovery collection, verification and operations."],
  ["DISCOVERY_STAFF", "Collect and maintain Discovery information."],
  ["SALES_MANAGER", "Manage contact, follow-up, claims and conversion workflow."],
  ["SALES_STAFF", "Perform sales contact and follow-up activity."],
  ["DATA_MANAGER", "Manage custom datasets, imports, exports and related data operations."],
  ["VIEWER", "Read-only access to approved operational information."],
] as const;

const rolePermissions: Record<string, string[]> = {
  SUPER_ADMIN: permissions.map(([key]) => key),

  ADMIN: [
    "DISCOVERY_VIEW","DISCOVERY_CREATE","DISCOVERY_EDIT","DISCOVERY_DELETE","DISCOVERY_RESTORE","DISCOVERY_STATUS_CHANGE",
    "TYPE_VIEW","TYPE_CREATE","TYPE_EDIT","TYPE_DISABLE",
    "AREA_VIEW","AREA_CREATE","AREA_EDIT","AREA_DISABLE","AREA_ADMIN",
    "SOURCE_VIEW","SOURCE_CREATE","SOURCE_EDIT",
    "CONTACT_VIEW","CONTACT_CREATE","CONTACT_EDIT",
    "TASK_VIEW","TASK_CREATE","TASK_EDIT","TASK_ASSIGN","TASK_COMPLETE","TASK_CANCEL","TASK_DELETE",
    "VERIFICATION_VIEW","VERIFICATION_CREATE","VERIFICATION_EDIT",
    "CLAIM_VIEW","CLAIM_CREATE","CLAIM_APPROVE","CLAIM_REJECT",
    "DISCOVERY_INTERNAL_NOTE_VIEW","DISCOVERY_INTERNAL_NOTE_CREATE","DISCOVERY_INTERNAL_NOTE_EDIT","DISCOVERY_INTERNAL_NOTE_DELETE",
    "USER_VIEW","USER_CREATE","USER_EDIT","USER_DISABLE","USER_PASSWORD_RESET",
    "CUSTOM_TABLE_VIEW","CUSTOM_TABLE_CREATE","CUSTOM_TABLE_EDIT","CUSTOM_TABLE_DELETE",
    "CUSTOM_FIELD_VIEW","CUSTOM_FIELD_CREATE","CUSTOM_FIELD_EDIT","CUSTOM_FIELD_DELETE",
    "CUSTOM_RECORD_VIEW","CUSTOM_RECORD_CREATE","CUSTOM_RECORD_EDIT","CUSTOM_RECORD_DELETE",
    "CUSTOM_RELATION_VIEW","CUSTOM_RELATION_CREATE","CUSTOM_RELATION_EDIT","CUSTOM_RELATION_DELETE",
    "DELETED_ITEMS_VIEW","DELETED_ITEMS_RESTORE",
    "IMPORT_DATA","EXPORT_DATA",
    "ANALYTICS_VIEW","ANALYTICS_STAFF_VIEW",
    "AUDIT_VIEW",
  ],

  DISCOVERY_MANAGER: [
    "DISCOVERY_VIEW","DISCOVERY_CREATE","DISCOVERY_EDIT","DISCOVERY_STATUS_CHANGE",
    "TYPE_VIEW","AREA_VIEW",
    "SOURCE_VIEW","SOURCE_CREATE","SOURCE_EDIT",
    "CONTACT_VIEW","CONTACT_CREATE",
    "TASK_VIEW","TASK_CREATE","TASK_EDIT","TASK_ASSIGN","TASK_COMPLETE","TASK_CANCEL",
    "VERIFICATION_VIEW","VERIFICATION_CREATE","VERIFICATION_EDIT",
    "CLAIM_VIEW","CLAIM_CREATE",
    "DISCOVERY_INTERNAL_NOTE_VIEW","DISCOVERY_INTERNAL_NOTE_CREATE","DISCOVERY_INTERNAL_NOTE_EDIT",
    "IMPORT_DATA","EXPORT_DATA",
    "ANALYTICS_VIEW","ANALYTICS_STAFF_VIEW",
  ],

  DISCOVERY_STAFF: [
    "DISCOVERY_VIEW","DISCOVERY_CREATE","DISCOVERY_EDIT",
    "TYPE_VIEW","AREA_VIEW",
    "SOURCE_VIEW","SOURCE_CREATE",
    "CONTACT_VIEW",
    "TASK_VIEW","TASK_CREATE","TASK_COMPLETE",
    "VERIFICATION_VIEW","VERIFICATION_CREATE",
    "DISCOVERY_INTERNAL_NOTE_VIEW","DISCOVERY_INTERNAL_NOTE_CREATE",
  ],

  SALES_MANAGER: [
    "DISCOVERY_VIEW","DISCOVERY_EDIT","DISCOVERY_STATUS_CHANGE",
    "TYPE_VIEW","AREA_VIEW",
    "CONTACT_VIEW","CONTACT_CREATE","CONTACT_EDIT",
    "TASK_VIEW","TASK_CREATE","TASK_EDIT","TASK_ASSIGN","TASK_COMPLETE","TASK_CANCEL",
    "CLAIM_VIEW","CLAIM_CREATE","CLAIM_APPROVE","CLAIM_REJECT",
    "DISCOVERY_INTERNAL_NOTE_VIEW","DISCOVERY_INTERNAL_NOTE_CREATE","DISCOVERY_INTERNAL_NOTE_EDIT",
    "EXPORT_DATA",
    "ANALYTICS_VIEW","ANALYTICS_STAFF_VIEW",
  ],

  SALES_STAFF: [
    "DISCOVERY_VIEW","DISCOVERY_STATUS_CHANGE",
    "TYPE_VIEW","AREA_VIEW",
    "CONTACT_VIEW","CONTACT_CREATE",
    "TASK_VIEW","TASK_CREATE","TASK_COMPLETE",
    "CLAIM_VIEW","CLAIM_CREATE",
    "DISCOVERY_INTERNAL_NOTE_VIEW","DISCOVERY_INTERNAL_NOTE_CREATE",
  ],

  DATA_MANAGER: [
    "DISCOVERY_VIEW","TYPE_VIEW","AREA_VIEW",
    "CUSTOM_TABLE_VIEW","CUSTOM_TABLE_CREATE","CUSTOM_TABLE_EDIT","CUSTOM_TABLE_DELETE",
    "CUSTOM_FIELD_VIEW","CUSTOM_FIELD_CREATE","CUSTOM_FIELD_EDIT","CUSTOM_FIELD_DELETE",
    "CUSTOM_RECORD_VIEW","CUSTOM_RECORD_CREATE","CUSTOM_RECORD_EDIT","CUSTOM_RECORD_DELETE",
    "CUSTOM_RELATION_VIEW","CUSTOM_RELATION_CREATE","CUSTOM_RELATION_EDIT","CUSTOM_RELATION_DELETE",
    "DELETED_ITEMS_VIEW","DELETED_ITEMS_RESTORE",
    "IMPORT_DATA","EXPORT_DATA","ANALYTICS_VIEW",
  ],

  VIEWER: [
    "DISCOVERY_VIEW","TYPE_VIEW","AREA_VIEW","SOURCE_VIEW","ANALYTICS_VIEW",
  ],
};

const discoveryTypes = [
  ["Hotel", "hotel"],
  ["Homestay", "homestay"],
  ["Lodge", "lodge"],
  ["Resort", "resort"],
  ["Campground", "campground"],
  ["Campsite", "campsite"],
  ["Restaurant", "restaurant"],
  ["Tour Operator", "tour-operator"],
  ["Other", "other"],
] as const;

async function main() {
  for (const [key, description] of permissions) {
    await prisma.permission.upsert({
      where: { key },
      update: { description },
      create: { key, description },
    });
  }

  for (const [name, description] of roles) {
    await prisma.role.upsert({
      where: { name },
      update: { description, isSystem: true, isActive: true },
      create: { name, description, isSystem: true, isActive: true },
    });
  }

  const storedRoles = await prisma.role.findMany({
    where: { name: { in: Object.keys(rolePermissions) } },
    select: { id: true, name: true },
  });

  const storedPermissions = await prisma.permission.findMany({
    select: { id: true, key: true },
  });

  const roleByName = new Map(storedRoles.map((r) => [r.name, r]));
  const permissionByKey = new Map(storedPermissions.map((p) => [p.key, p]));

  for (const [roleName, permissionKeys] of Object.entries(rolePermissions)) {
    const role = roleByName.get(roleName);
    if (!role) throw new Error(`Seed role not found: ${roleName}`);

    for (const permissionKey of permissionKeys) {
      const permission = permissionByKey.get(permissionKey);
      if (!permission) throw new Error(`Seed permission not found: ${permissionKey}`);

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: permission.id,
          },
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId: permission.id,
        },
      });
    }
  }

  for (const [name, slug] of discoveryTypes) {
    await prisma.discoveryType.upsert({
      where: { slug },
      update: { name },
      create: { name, slug, isActive: true },
    });
  }
}

main()
  .catch((error) => {
    console.error("Database seed failed.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

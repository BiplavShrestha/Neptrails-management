import { ACTIVE_DISCOVERY_WHERE, rejectedFromStatus, type ActiveDiscoveryStatus } from "@/lib/discovery-workflow";
import {
  DiscoveryStatus,
  DiscoveryTaskStatus,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import type { AuthUser } from "@/server/auth/types";
import {
  isCanonicalContactValue,
  NO_ANSWER_ATTEMPT_STATE,
  WRONG_NUMBER_OUTCOME,
} from "@/lib/contact-outcomes";

const DISCOVERY_METRICS = {
  active: {
    title: "Active Discoveries",
    description: "Non-deleted Discoveries in the four-state workflow.",
    permissions: ["DISCOVERY_VIEW"],
    where: { ...ACTIVE_DISCOVERY_WHERE },
  },
  contacted: {
    title: "Ever Contacted",
    description: "Active Discoveries with at least one Contact Log.",
    permissions: ["DISCOVERY_VIEW", "CONTACT_VIEW"],
    where: { ...ACTIVE_DISCOVERY_WHERE, contactLogs: { some: {} } },
  },
  discovery: {
    title: "Discovery", description: "Active Discoveries in the initial Discovery state.",
    permissions: ["DISCOVERY_VIEW"], where: { ...ACTIVE_DISCOVERY_WHERE, status: DiscoveryStatus.DISCOVERED },
  },
  verificationContact: {
    title: "Verification & Contact", description: "Active Discoveries in Phase 1.",
    permissions: ["DISCOVERY_VIEW"], where: { ...ACTIVE_DISCOVERY_WHERE, status: DiscoveryStatus.VERIFICATION_CONTACT },
  },
  ownershipClaim: {
    title: "Ownership Claim", description: "Active Discoveries in Phase 2; this does not confirm ownership approval.",
    permissions: ["DISCOVERY_VIEW"], where: { ...ACTIVE_DISCOVERY_WHERE, status: DiscoveryStatus.OWNERSHIP_CLAIM },
  },
  makingBookable: {
    title: "Making Bookable", description: "Active Discoveries in Phase 3; this does not confirm bookability.",
    permissions: ["DISCOVERY_VIEW"], where: { ...ACTIVE_DISCOVERY_WHERE, status: DiscoveryStatus.MAKING_BOOKABLE },
  },
  rejected: {
    title: "Rejected", description: "Non-deleted Discoveries rejected from any workflow phase. Each row shows its phase before rejection when recorded.",
    permissions: ["DISCOVERY_VIEW"], where: { deletedAt: null, status: DiscoveryStatus.REJECTED },
  },
} satisfies Record<
  string,
  {
    title: string;
    description: string;
    permissions: readonly string[];
    where: Prisma.DiscoveryWhereInput;
  }
>;

const TASK_METRICS = {
  pendingTasks: {
    title: "Pending Tasks",
    description: "Active, non-deleted Tasks that are currently pending.",
    permissions: ["DISCOVERY_VIEW", "TASK_VIEW"],
    isOverdueOnly: false,
  },
  overdueTasks: {
    title: "Overdue Tasks",
    description: "Pending Tasks with a due date before the current server time.",
    permissions: ["DISCOVERY_VIEW", "TASK_VIEW"],
    isOverdueOnly: true,
  },
} as const;

const CONTACT_ATTEMPT_METRICS = {
  noAnswerAttempts: {
    title: "No Answer Attempts",
    description: "Active Discoveries whose latest Contact Log has Attempt State No Answer.",
    permissions: ["DISCOVERY_VIEW", "CONTACT_VIEW"],
    field: "attemptState",
    value: NO_ANSWER_ATTEMPT_STATE,
  },
  wrongNumberAttempts: {
    title: "Wrong Number Attempts",
    description: "Active Discoveries whose latest Contact Log has Feedback Wrong Number.",
    permissions: ["DISCOVERY_VIEW", "CONTACT_VIEW"],
    field: "outcome",
    value: WRONG_NUMBER_OUTCOME,
  },
} satisfies Record<
  string,
  {
    title: string;
    description: string;
    permissions: readonly string[];
    field: "attemptState" | "outcome";
    value: string;
  }
>;

export type DashboardDrilldownKey =
  | keyof typeof DISCOVERY_METRICS
  | keyof typeof TASK_METRICS
  | keyof typeof CONTACT_ATTEMPT_METRICS;

export type DashboardDiscoveryDrilldownItem = {
  id: string;
  fid: number;
  propertyName: string | null;
  detail: string | null;
  status: DiscoveryStatus;
  rejectedFromStatus: ActiveDiscoveryStatus | null;
  typeName: string | null;
  areaName: string | null;
};

export type DashboardTaskDrilldownItem = {
  id: string;
  title: string;
  dueAt: string | null;
  isOverdue: boolean;
  assignedToName: string | null;
  discovery: {
    id: string;
    fid: number;
    propertyName: string | null;
    detail: string | null;
  };
};

export type DashboardContactAttemptDrilldownItem = {
  id: string;
  contactedAt: string;
  contactNumber: string | null;
  attemptState: string | null;
  outcome: string | null;
  contactedByName: string | null;
  remarks: string | null;
  discovery: {
    id: string;
    fid: number;
    propertyName: string | null;
    detail: string | null;
  };
};

type DrilldownPage = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type DashboardDrilldownData =
  | (DrilldownPage & {
      kind: "discoveries";
      title: string;
      description: string;
      records: DashboardDiscoveryDrilldownItem[];
    })
  | (DrilldownPage & {
      kind: "tasks";
      title: string;
      description: string;
      records: DashboardTaskDrilldownItem[];
    })
  | (DrilldownPage & {
      kind: "contactAttempts";
      title: string;
      description: string;
      records: DashboardContactAttemptDrilldownItem[];
    });

const PAGE_SIZE = 25;

export function isDashboardDrilldownKey(
  value: string,
): value is DashboardDrilldownKey {
  return Object.hasOwn(DISCOVERY_METRICS, value) ||
    Object.hasOwn(TASK_METRICS, value) ||
    Object.hasOwn(CONTACT_ATTEMPT_METRICS, value);
}

export function dashboardDrilldownPermissions(
  key: DashboardDrilldownKey,
): readonly string[] {
  return Object.hasOwn(DISCOVERY_METRICS, key)
    ? DISCOVERY_METRICS[key as keyof typeof DISCOVERY_METRICS].permissions
    : Object.hasOwn(CONTACT_ATTEMPT_METRICS, key)
      ? CONTACT_ATTEMPT_METRICS[key as keyof typeof CONTACT_ATTEMPT_METRICS].permissions
      : TASK_METRICS[key as keyof typeof TASK_METRICS].permissions;
}

export async function getDashboardDrilldown(
  client: PrismaClient,
  actor: AuthUser,
  key: DashboardDrilldownKey,
  requestedPage: number,
  now = new Date(),
): Promise<DashboardDrilldownData> {
  assertPasswordChangeState(actor);
  for (const permission of dashboardDrilldownPermissions(key)) {
    assertPermission(actor, permission);
  }

  const page = Math.max(1, requestedPage);
  if (Object.hasOwn(DISCOVERY_METRICS, key)) {
    const config = DISCOVERY_METRICS[key as keyof typeof DISCOVERY_METRICS];
    const where = config.where;
    const total = await client.discovery.count({ where });
    const totalPages = Math.ceil(total / PAGE_SIZE);
    const currentPage = Math.min(page, Math.max(1, totalPages));
    const currentRows = await client.discovery.findMany({
      where,
      select: {
        id: true,
        fid: true,
        propertyName: true,
        name: true,
        status: true,
        statusHistory: {
          select: { previousStatus: true, newStatus: true },
          orderBy: [{ changedAt: "desc" }, { id: "desc" }],
          take: 1,
        },
        type: { select: { name: true } },
        area: { select: { name: true } },
      },
      orderBy: [{ fid: "asc" }],
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    });

    return {
      kind: "discoveries",
      title: config.title,
      description: config.description,
      page: currentPage,
      pageSize: PAGE_SIZE,
      total,
      totalPages,
      records: currentRows.map((row) => ({
        id: row.id,
        fid: row.fid,
        propertyName: row.propertyName,
        detail: row.name,
        status: row.status,
        rejectedFromStatus: rejectedFromStatus(row.status, row.statusHistory?.[0]),
        typeName: row.type?.name ?? null,
        areaName: row.area?.name ?? null,
      })),
    };
  }

  if (Object.hasOwn(CONTACT_ATTEMPT_METRICS, key)) {
    const config = CONTACT_ATTEMPT_METRICS[key as keyof typeof CONTACT_ATTEMPT_METRICS];
    const currentRows = await client.contactLog.findMany({
      where: { discovery: ACTIVE_DISCOVERY_WHERE },
      distinct: ["discoveryId"],
      select: {
        id: true,
        discoveryId: true,
        contactedAt: true,
        createdAt: true,
        contactNumber: true,
        attemptState: true,
        outcome: true,
        details: true,
        createdBy: { select: { name: true } },
        discovery: {
          select: {
            id: true,
            fid: true,
            propertyName: true,
            name: true,
          },
        },
      },
      orderBy: [
        { discoveryId: "asc" },
        { contactedAt: "desc" },
        { createdAt: "desc" },
        { id: "asc" },
      ],
    });
    const matchingRows = currentRows
      .filter((row) => isCanonicalContactValue(row[config.field], config.value))
      .sort((left, right) =>
        right.contactedAt.getTime() - left.contactedAt.getTime() ||
        left.id.localeCompare(right.id),
      );
    const total = matchingRows.length;
    const totalPages = Math.ceil(total / PAGE_SIZE);
    const currentPage = Math.min(page, Math.max(1, totalPages));
    const pageRows = matchingRows.slice(
      (currentPage - 1) * PAGE_SIZE,
      currentPage * PAGE_SIZE,
    );

    return {
      kind: "contactAttempts",
      title: config.title,
      description: config.description,
      page: currentPage,
      pageSize: PAGE_SIZE,
      total,
      totalPages,
      records: pageRows.map((row) => ({
        id: row.id,
        contactedAt: row.contactedAt.toISOString(),
        contactNumber: row.contactNumber,
        attemptState: row.attemptState,
        outcome: row.outcome,
        contactedByName: row.createdBy?.name ?? null,
        remarks: row.details,
        discovery: {
          id: row.discovery.id,
          fid: row.discovery.fid,
          propertyName: row.discovery.propertyName,
          detail: row.discovery.name,
        },
      })),
    };
  }

  const config = TASK_METRICS[key as keyof typeof TASK_METRICS];
  const where: Prisma.DiscoveryTaskWhereInput = {
    deletedAt: null,
    discovery: ACTIVE_DISCOVERY_WHERE,
    status: DiscoveryTaskStatus.PENDING,
    ...(config.isOverdueOnly ? { dueAt: { lt: now } } : {}),
  };
  const total = await client.discoveryTask.count({ where });
  const totalPages = Math.ceil(total / PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(1, totalPages));
  const currentRows = await client.discoveryTask.findMany({
    where,
    select: {
      id: true,
      title: true,
      dueAt: true,
      assignedTo: { select: { name: true } },
      discovery: {
        select: {
          id: true,
          fid: true,
          propertyName: true,
          name: true,
        },
      },
    },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    skip: (currentPage - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  return {
    kind: "tasks",
    title: config.title,
    description: config.description,
    page: currentPage,
    pageSize: PAGE_SIZE,
    total,
    totalPages,
    records: currentRows.map((row) => ({
      id: row.id,
      title: row.title,
      dueAt: row.dueAt?.toISOString() ?? null,
      isOverdue: row.dueAt !== null && row.dueAt < now,
      assignedToName: row.assignedTo?.name ?? null,
      discovery: {
        id: row.discovery.id,
        fid: row.discovery.fid,
        propertyName: row.discovery.propertyName,
        detail: row.discovery.name,
      },
    })),
  };
}

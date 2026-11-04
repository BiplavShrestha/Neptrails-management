import type {
  DiscoveryClaimStatus,
  DiscoveryStatus,
  DiscoveryTaskStatus,
  VerificationResult,
} from "@prisma/client";

export type AnalyticsRangePreset =
  | "last7"
  | "last30"
  | "last90"
  | "thisYear"
  | "custom";

export type AnalyticsBucketSize = "day" | "week" | "month";

export type AnalyticsDateRange = {
  preset: AnalyticsRangePreset;
  label: string;
  from: Date;
  toExclusive: Date;
  bucketSize: AnalyticsBucketSize;
  boundarySemantics: "UTC [from, toExclusive)";
  customFrom: string | null;
  customTo: string | null;
};

export type AnalyticsRangeResponse = Omit<
  AnalyticsDateRange,
  "from" | "toExclusive"
> & {
  from: string;
  toExclusive: string;
};

export type CountBreakdown = {
  key: string;
  label: string;
  count: number;
};

export type StatusBreakdown = CountBreakdown & {
  status: DiscoveryStatus;
  shareOfActive: number;
};

export type TimeSeriesName =
  | "discoveriesCreated"
  | "contacts"
  | "statusTransitions"
  | "tasksCompleted"
  | "claimsRequested";

export type TimeSeriesBucket = {
  start: string;
  label: string;
  values: Partial<Record<TimeSeriesName, number>>;
};

export type UpcomingTask = {
  id: string;
  discoveryId: string;
  discoveryLabel: string;
  title: string;
  assignedTo: { id: string; name: string } | null;
  dueAt: string;
  status: DiscoveryTaskStatus;
  isOverdue: boolean;
};

export type DashboardActivity = {
  id: string;
  kind:
    | "DISCOVERY_CREATED"
    | "STATUS_CHANGED"
    | "CONTACT_RECORDED"
    | "TASK_COMPLETED"
    | "CLAIM_REQUESTED";
  occurredAt: string;
  title: string;
  detail: string;
  discoveryId: string;
};

export type DashboardData = {
  generatedAt: string;
  discoverySummary: null | {
    activeDiscoveries: number;
    everContacted: number | null;
    discovery: number;
    verificationContact: number;
    ownershipClaim: number;
    makingBookable: number;
    rejected: number;
    workflowSnapshot: StatusBreakdown[] | null;
  };
  contactSummary: null | {
    noAnswerAttempts: number;
    noAnswerNumbers: number;
    wrongNumberAttempts: number;
    wrongNumberNumbers: number;
  };
  taskSummary: null | {
    pending: number;
    overdue: number;
    upcoming: UpcomingTask[];
  };
  recentActivity: DashboardActivity[] | null;
};

export type OperationalAnalytics = {
  generatedAt: string;
  range: AnalyticsRangeResponse;
  overview: Array<{
    key: string;
    label: string;
    value: number;
    semantics: "current" | "event" | "historical";
  }>;
  discoveries: null | {
    active: number;
    createdInRange: number;
    everContacted: number | null;
    statusBreakdown: StatusBreakdown[];
    typeBreakdown: Array<CountBreakdown & { isActive: boolean | null }>;
    areaBreakdown: Array<CountBreakdown & { isActive: boolean | null }>;
    transitionCount: number;
    transitionsByNewStatus: Array<CountBreakdown & { status: DiscoveryStatus }>;
    transitionPairs: Array<{
      previousStatus: DiscoveryStatus | null;
      newStatus: DiscoveryStatus;
      count: number;
    }>;
  };
  contacts: null | {
    totalLogs: number;
    uniqueDiscoveries: number;
    contactMode: CountBreakdown[];
    attemptState: CountBreakdown[];
    outcome: CountBreakdown[];
  };
  tasks: null | {
    current: Array<CountBreakdown & { status: DiscoveryTaskStatus }>;
    pending: number;
    overdue: number;
    createdInRange: number;
    completedInRange: number;
  };
  claims: null | {
    pending: number;
    requestedInRange: number;
    approvedInRange: number;
    rejectedInRange: number;
    current: Array<CountBreakdown & { status: DiscoveryClaimStatus }>;
  };
  verifications: null | {
    totalInRange: number;
    results: Array<CountBreakdown & { result: VerificationResult }>;
  };
  sources: null | {
    totalCurrentSources: number;
    sourceTypes: CountBreakdown[];
    semantics: "Current source records linked to active Discoveries; date-range independent.";
  };
  timeSeries: {
    series: Array<{ key: TimeSeriesName; label: string }>;
    buckets: TimeSeriesBucket[];
  };
};

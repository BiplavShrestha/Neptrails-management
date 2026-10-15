"use client";

import { useState } from "react";

import { ContactLogs } from "./contact-logs";
import { getDiscoveryWorkflowCapabilities, type DiscoveryStatusValue } from "./discovery-record";
import { DiscoveryStatusWorkflow } from "./discovery-status-workflow";
import { DiscoveryTasks } from "./discovery-tasks";

export function DiscoveryCallWorkflow({ discoveryId, currentStatus, permissions, onStatusChanged }: {
  discoveryId: string;
  currentStatus: DiscoveryStatusValue;
  permissions: readonly string[];
  onStatusChanged: (status: DiscoveryStatusValue) => void;
}) {
  const capabilities = getDiscoveryWorkflowCapabilities(permissions);
  const [refreshKey, setRefreshKey] = useState(0);

  function handleStatusChanged(status: DiscoveryStatusValue) {
    onStatusChanged(status);
    // Refresh both status controls without remounting open contact/task drafts.
    setRefreshKey((current) => current + 1);
  }

  return (
    <div id="call-workflow" className="scroll-mt-6">
      <DiscoveryStatusWorkflow
        discoveryId={discoveryId}
        currentStatus={currentStatus}
        canChangeStatus={capabilities.canChangeStatus}
        onStatusChanged={handleStatusChanged}
        refreshKey={refreshKey}
      />
      <ContactLogs
        discoveryId={discoveryId}
        canView={capabilities.canViewContacts}
        canCreate={capabilities.canCreateContact}
        canEdit={capabilities.canEditContact}
        canChangeStatus={capabilities.canChangeStatus}
        onStatusChanged={handleStatusChanged}
        refreshKey={refreshKey}
      />
      <DiscoveryTasks
        discoveryId={discoveryId}
        canView={capabilities.canViewTasks}
        canCreate={capabilities.canCreateTask}
        canEdit={capabilities.canEditTask}
        canAssign={capabilities.canAssignTask}
        canComplete={capabilities.canCompleteTask}
        canCancel={capabilities.canCancelTask}
        canDelete={capabilities.canDeleteTask}
      />
    </div>
  );
}

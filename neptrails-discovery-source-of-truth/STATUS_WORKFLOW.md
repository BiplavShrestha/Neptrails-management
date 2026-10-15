# STATUS_WORKFLOW.md

## Discovery Statuses

- DISCOVERED
- CONTACTED
- FOLLOW_UP
- INTERESTED
- OWNERSHIP_REQUESTED
- OWNERSHIP_TAKEN
- ONBOARDING
- LISTED
- BOOKABLE
- NOT_INTERESTED
- UNREACHABLE
- REMOVAL_REQUESTED
- REMOVED
- INVALID
- DUPLICATE

## Legacy Values

`VERIFIED` and `PUBLISHED` are retained only for existing records and history.
New workflows do not enter these states. Existing records in either state can
move directly to `CONTACTED`.

## Primary Success Path

DISCOVERED → CONTACTED → INTERESTED → OWNERSHIP_REQUESTED → OWNERSHIP_TAKEN → ONBOARDING → LISTED → BOOKABLE

## Recommended Allowed Transitions

### DISCOVERED
- CONTACTED
- INVALID
- DUPLICATE
- REMOVAL_REQUESTED

### VERIFIED (legacy)
- CONTACTED
- DISCOVERED
- INVALID
- DUPLICATE
- REMOVAL_REQUESTED

### PUBLISHED (legacy)
- CONTACTED
- FOLLOW_UP
- INVALID
- DUPLICATE
- REMOVAL_REQUESTED

### CONTACTED
- FOLLOW_UP
- INTERESTED
- NOT_INTERESTED
- UNREACHABLE
- REMOVAL_REQUESTED

### FOLLOW_UP
- CONTACTED
- FOLLOW_UP
- INTERESTED
- NOT_INTERESTED
- UNREACHABLE
- REMOVAL_REQUESTED

### INTERESTED
- FOLLOW_UP
- OWNERSHIP_REQUESTED
- NOT_INTERESTED
- REMOVAL_REQUESTED

### OWNERSHIP_REQUESTED
- OWNERSHIP_TAKEN
- INTERESTED
- FOLLOW_UP
- NOT_INTERESTED
- REMOVAL_REQUESTED

### OWNERSHIP_TAKEN
- ONBOARDING
- FOLLOW_UP
- REMOVAL_REQUESTED

### ONBOARDING
- LISTED
- FOLLOW_UP
- REMOVAL_REQUESTED

### LISTED
- BOOKABLE
- ONBOARDING
- REMOVAL_REQUESTED

### BOOKABLE
- LISTED
- REMOVAL_REQUESTED

### NOT_INTERESTED
- CONTACTED
- FOLLOW_UP
- INTERESTED
- REMOVAL_REQUESTED

### UNREACHABLE
- CONTACTED
- FOLLOW_UP
- REMOVAL_REQUESTED

### REMOVAL_REQUESTED
- REMOVED
- CONTACTED
- INTERESTED
- OWNERSHIP_TAKEN
- ONBOARDING
- LISTED
- BOOKABLE

The non-REMOVED transition should be selected only when business context supports cancellation of the removal request.

### REMOVED
- DISCOVERED

### INVALID
- DISCOVERED

### DUPLICATE
- DISCOVERED

## Rules

- Generic Discovery PATCH must not change status.
- Use a dedicated status service.
- Validate transition server-side.
- Create `DiscoveryStatusHistory` for every successful change.
- Create AuditLog.
- Same-status changes are normally no-op.
- FOLLOW_UP → FOLLOW_UP should usually be represented by a new contact/task rather than fake history.
- Exceptional/backward transitions should require or strongly recommend a reason.
- LISTED and BOOKABLE are internal manual states.
- REMOVED is a business state, not database soft deletion.

## Legacy State Mapping

- Took ownership → OWNERSHIP_TAKEN
- Turned bookable → BOOKABLE
- will schedule later → FOLLOW_UP
- Not interested → NOT_INTERESTED
- Requested for removing his property → REMOVAL_REQUESTED

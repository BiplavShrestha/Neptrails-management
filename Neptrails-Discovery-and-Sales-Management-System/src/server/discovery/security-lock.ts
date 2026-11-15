// Every operation that can change the DiscoveryArea hierarchy or active parent
// eligibility must acquire this transaction-scoped lock before reading state.
// With READ COMMITTED transactions, a waiter re-reads the committed graph
// after acquiring the lock, so concurrent parent updates cannot create a cycle
// from stale hierarchy snapshots.
export const DISCOVERY_AREA_HIERARCHY_LOCK_ID = BigInt(
  "0x4e545f4152454153",
);

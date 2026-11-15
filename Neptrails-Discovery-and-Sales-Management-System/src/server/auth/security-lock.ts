// Shared by bootstrap and every operation that can change active SUPER_ADMIN
// coverage. All callers must use it as a transaction-scoped advisory lock.
export const SUPER_ADMIN_STATE_LOCK_ID = BigInt("0x4e545f5355504552");

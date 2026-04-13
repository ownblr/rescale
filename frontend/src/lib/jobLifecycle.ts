/** Lifecycle phases where condition flags must not be added (finished or aborted). */
const TERMINAL_LIFECYCLE_FOR_CONDITIONS = new Set([
  'COMPLETED',
  'FAILED',
  'CANCELLED',
])

export function canAddConditionsToJob(lifecycleStatus: string): boolean {
  return !TERMINAL_LIFECYCLE_FOR_CONDITIONS.has(lifecycleStatus)
}

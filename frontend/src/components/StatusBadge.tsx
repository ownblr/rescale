import type { JobLifecycleStatus } from '../types/api'

const STATUS_STYLES: Record<
  JobLifecycleStatus,
  { bg: string; color: string; dot?: string }
> = {
  PENDING: {
    bg: 'rgba(42,42,58,0.8)',
    color: 'var(--text-secondary)',
  },
  RUNNING: {
    bg: 'rgba(30,58,138,0.2)',
    color: '#93c5fd',
    dot: 'var(--info)',
  },
  COMPLETED: {
    bg: 'rgba(6,78,59,0.2)',
    color: '#6ee7b7',
    dot: 'var(--success)',
  },
  FAILED: {
    bg: 'rgba(127,29,29,0.2)',
    color: '#fca5a5',
    dot: 'var(--danger)',
  },
  CANCELLED: {
    bg: 'rgba(120,53,15,0.2)',
    color: '#fcd34d',
    dot: 'var(--warning)',
  },
}

interface StatusBadgeProps {
  status: JobLifecycleStatus
  id: string
  /** When false, omit data-testid (e.g. detail panel duplicate when row already exposes the badge). */
  withTestId?: boolean
}

export function StatusBadge({ status, id, withTestId = true }: StatusBadgeProps): JSX.Element {
  const cfg = STATUS_STYLES[status]
  return (
    <span
      {...(withTestId ? { 'data-testid': `job-lifecycle-status-${id}` } : {})}
      role="status"
      aria-label={`Lifecycle: ${status}`}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{ background: cfg.bg, color: cfg.color }}
    >
      {cfg.dot ? (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: cfg.dot }} />
      ) : null}
      <span className="truncate">{status}</span>
    </span>
  )
}

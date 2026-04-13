import { useQuery } from '@tanstack/react-query'

import { getJobHistory } from '../lib/api'
import { useSession } from '../lib/SessionContext'

interface JobHistoryPanelProps {
  jobId: string
}

function categoryStyle(cat: 'LIFECYCLE' | 'CONDITION'): { border: string; label: string; labelBg: string } {
  if (cat === 'LIFECYCLE') {
    return {
      border: 'var(--info)',
      label: 'Lifecycle',
      labelBg: 'rgba(59, 130, 246, 0.15)',
    }
  }
  return {
    border: 'var(--accent)',
    label: 'Condition',
    labelBg: 'var(--accent-muted)',
  }
}

export function JobHistoryPanel({ jobId }: JobHistoryPanelProps): JSX.Element {
  const { ready } = useSession()
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['job', jobId, 'history'] as const,
    queryFn: () => getJobHistory(jobId),
    enabled: ready && Boolean(jobId),
  })

  const entries = [...(data?.data ?? [])].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  )

  if (isLoading) {
    return (
      <div data-testid="history-panel" className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-12 animate-pulse rounded-lg border px-3 py-2"
            style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }}
          />
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div data-testid="history-panel" className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        Failed to load history.{' '}
        <button type="button" className="underline" onClick={() => void refetch()}>
          Retry
        </button>
      </div>
    )
  }

  return (
    <div data-testid="history-panel" className="space-y-3">
      {entries.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          No history
        </p>
      ) : (
        <ul className="space-y-3">
          {entries.map((e) => {
            const cs = categoryStyle(e.category)
            return (
              <li
                key={e.id}
                role="listitem"
                className="overflow-hidden rounded-lg border text-sm"
                style={{
                  borderColor: 'var(--border-subtle)',
                  background: 'var(--surface-raised)',
                  borderLeftWidth: '3px',
                  borderLeftColor: cs.border,
                }}
              >
                <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span
                    className="rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                    style={{ background: cs.labelBg, color: 'var(--text-secondary)' }}
                  >
                    {cs.label}
                  </span>
                  <span
                    className="rounded px-2 py-0.5 text-[10px] font-semibold uppercase"
                    style={{
                      background: e.is_active ? 'rgba(16, 185, 129, 0.15)' : 'rgba(68, 68, 90, 0.4)',
                      color: e.is_active ? 'var(--success)' : 'var(--text-muted)',
                    }}
                  >
                    {e.is_active ? 'Active' : 'Inactive'}
                  </span>
                  <time
                    className="ml-auto font-mono text-[11px]"
                    style={{ color: 'var(--text-primary)' }}
                    dateTime={e.timestamp}
                  >
                    {new Date(e.timestamp).toLocaleString()}
                  </time>
                </div>
                <div className="px-3 py-2">
                  <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {e.status_type}
                  </p>
                  {e.notes ? (
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {e.notes}
                    </p>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

import { useQuery } from '@tanstack/react-query'

import type { AuditEventType, JobAuditEntry } from '../types/api'
import { getJobAudit } from '../lib/api'
import { useSession } from '../lib/SessionContext'

interface JobAuditPanelProps {
  jobId: string
}

function eventTypeStyle(t: AuditEventType): { accent: string; bg: string } {
  switch (t) {
    case 'JOB_CREATED':
      return { accent: 'var(--success)', bg: 'rgba(16, 185, 129, 0.12)' }
    case 'JOB_DELETED':
      return { accent: 'var(--danger)', bg: 'rgba(239, 68, 68, 0.12)' }
    case 'LIFECYCLE_TRANSITIONED':
      return { accent: 'var(--info)', bg: 'rgba(59, 130, 246, 0.12)' }
    case 'CONDITION_ADDED':
    case 'CONDITION_REMOVED':
      return { accent: 'var(--accent)', bg: 'var(--accent-muted)' }
    case 'JOB_UPDATED':
      return { accent: 'var(--warning)', bg: 'rgba(245, 158, 11, 0.12)' }
    default:
      return { accent: 'var(--border)', bg: 'var(--surface-raised)' }
  }
}

function formatStateLabel(state: Record<string, unknown> | null): JSX.Element {
  if (!state || typeof state !== 'object') {
    return <span style={{ color: 'var(--text-muted)' }}>—</span>
  }
  const rows: { k: string; v: string }[] = []
  if ('name' in state && state.name != null) rows.push({ k: 'Name', v: String(state.name) })
  if ('lifecycle_status' in state && state.lifecycle_status != null) {
    rows.push({ k: 'Lifecycle', v: String(state.lifecycle_status) })
  }
  if ('version' in state && state.version != null) rows.push({ k: 'Version', v: String(state.version) })
  if ('active_conditions' in state && Array.isArray(state.active_conditions)) {
    const ac = state.active_conditions as unknown[]
    rows.push({ k: 'Conditions', v: ac.length ? ac.join(', ') : '(none)' })
  }
  if (rows.length === 0) {
    return (
      <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {JSON.stringify(state, null, 2)}
      </pre>
    )
  }
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
      {rows.map((r) => (
        <div key={r.k} className="contents">
          <dt className="font-medium" style={{ color: 'var(--text-muted)' }}>
            {r.k}
          </dt>
          <dd style={{ color: 'var(--text-primary)' }}>{r.v}</dd>
        </div>
      ))}
    </dl>
  )
}

function AuditStateBlock({
  title,
  accent,
  children,
}: {
  title: string
  accent: string
  children: JSX.Element
}): JSX.Element {
  return (
    <div className="rounded-md border p-2" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg)' }}>
      <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: accent }}>
        {title}
      </div>
      <div>{children}</div>
    </div>
  )
}

export function JobAuditPanel({ jobId }: JobAuditPanelProps): JSX.Element {
  const { ready } = useSession()
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['job', jobId, 'audit'] as const,
    queryFn: () => getJobAudit(jobId),
    enabled: ready && Boolean(jobId),
  })

  const entries: JobAuditEntry[] = [...(data?.data ?? [])].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  )

  if (isLoading) {
    return (
      <div data-testid="audit-panel" className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-14 animate-pulse rounded-lg border px-3 py-2"
            style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }}
          />
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div data-testid="audit-panel" className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        Failed to load audit log.{' '}
        <button type="button" className="underline" onClick={() => void refetch()}>
          Retry
        </button>
      </div>
    )
  }

  return (
    <div data-testid="audit-panel" className="space-y-3">
      {entries.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          No audit entries
        </p>
      ) : (
        <ul className="space-y-3">
          {entries.map((e) => {
            const st = eventTypeStyle(e.event_type)
            return (
              <li
                key={e.id}
                data-testid={`audit-entry-${e.id}`}
                className="overflow-hidden rounded-lg border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  background: 'var(--surface-raised)',
                  borderTopWidth: '3px',
                  borderTopColor: st.accent,
                }}
              >
                <div className="flex flex-wrap items-start gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-subtle)', background: st.bg }}>
                  <span
                    className="rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {e.event_type}
                  </span>
                  <time className="ml-auto font-mono text-[11px]" style={{ color: 'var(--text-primary)' }} dateTime={e.timestamp}>
                    {new Date(e.timestamp).toLocaleString()}
                  </time>
                </div>
                <div className="grid gap-2 p-3 sm:grid-cols-2">
                  <AuditStateBlock title="Before" accent="var(--text-muted)">
                    {formatStateLabel(e.before_state)}
                  </AuditStateBlock>
                  <AuditStateBlock title="After" accent="var(--success)">
                    {formatStateLabel(e.after_state)}
                  </AuditStateBlock>
                </div>
                <div
                  className="flex flex-wrap gap-x-4 gap-y-1 border-t px-3 py-2 font-mono text-[10px]"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  <span title={e.session_key}>
                    Session: {e.session_key.length > 12 ? `${e.session_key.slice(0, 12)}…` : e.session_key || '—'}
                  </span>
                  {e.request_id ? <span>Request: {e.request_id}</span> : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

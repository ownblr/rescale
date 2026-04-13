import { useEffect, useState } from 'react'

import { useQueryClient } from '@tanstack/react-query'

import type { AuditEventType } from '../types/api'

interface EventStreamFeedProps {
  jobId: string
}

interface StreamEvent {
  id: string
  event_type?: AuditEventType
  timestamp?: string
  before_state?: Record<string, unknown> | null
  after_state?: Record<string, unknown> | null
  session_key?: string
  request_id?: string
}

function eventTypeStyle(t: string | undefined): { accent: string; bg: string } {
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

function formatStatePreview(state: Record<string, unknown> | null | undefined): string {
  if (!state || typeof state !== 'object') return '—'
  const parts: string[] = []
  if ('lifecycle_status' in state && state.lifecycle_status != null) {
    parts.push(String(state.lifecycle_status))
  }
  if ('version' in state && state.version != null) {
    parts.push(`v${String(state.version)}`)
  }
  if ('active_conditions' in state && Array.isArray(state.active_conditions)) {
    const ac = state.active_conditions as unknown[]
    if (ac.length) parts.push(ac.join(', '))
  }
  return parts.length ? parts.join(' · ') : '…'
}

export function EventStreamFeed({ jobId }: EventStreamFeedProps): JSX.Element {
  const queryClient = useQueryClient()
  const [events, setEvents] = useState<StreamEvent[]>([])

  useEffect(() => {
    const es = new EventSource(`/api/jobs/${jobId}/stream/`)
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as StreamEvent
        const id = data.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
        setEvents((prev) => [{ ...data, id }, ...prev].slice(0, 80))
        void queryClient.invalidateQueries({ queryKey: ['job', jobId] })
      } catch {
        // ignore malformed
      }
    }
    es.onerror = () => {
      es.close()
    }
    return () => {
      es.close()
    }
  }, [jobId, queryClient])

  return (
    <div
      data-testid="event-stream-feed"
      aria-live="polite"
      className="flex max-h-[min(28rem,55vh)] min-h-[10rem] flex-col overflow-hidden rounded-lg border"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }}
    >
      <div
        className="shrink-0 border-b px-3 py-2 text-[11px] font-semibold uppercase tracking-wide"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        Live feed
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {events.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            Listening for events…
          </p>
        ) : (
          <ul className="space-y-2">
            {events.map((e) => {
              const st = eventTypeStyle(e.event_type)
              const label = e.event_type ?? 'EVENT'
              return (
                <li
                  key={e.id}
                  className="overflow-hidden rounded-md border text-xs"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    background: 'var(--bg)',
                    borderLeftWidth: '3px',
                    borderLeftColor: st.accent,
                  }}
                >
                  <div className="flex flex-wrap items-center gap-2 px-2 py-1.5" style={{ background: st.bg }}>
                    <span className="font-mono font-semibold uppercase tracking-wide" style={{ color: 'var(--text-primary)' }}>
                      {label}
                    </span>
                    {e.timestamp ? (
                      <time className="ml-auto font-mono text-[10px]" style={{ color: 'var(--text-primary)' }} dateTime={e.timestamp}>
                        {new Date(e.timestamp).toLocaleString()}
                      </time>
                    ) : null}
                  </div>
                  <div className="grid gap-1 px-2 py-2 sm:grid-cols-2">
                    <div>
                      <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                        Before
                      </div>
                      <div className="mt-0.5 break-words font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {formatStatePreview(e.before_state ?? null)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--success)' }}>
                        After
                      </div>
                      <div className="mt-0.5 break-words font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {formatStatePreview(e.after_state ?? null)}
                      </div>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

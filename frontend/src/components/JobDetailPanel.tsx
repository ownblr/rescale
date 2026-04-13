import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useDeleteJob, useRemoveCondition } from '../hooks/useJobMutations'
import { getJob } from '../lib/api'
import { useSession } from '../lib/SessionContext'
import type { JobCondition } from '../types/api'
import { AddConditionButton } from './AddConditionButton'
import { ConditionChip } from './ConditionChip'
import { EventStreamFeed } from './EventStreamFeed'
import { JobAuditPanel } from './JobAuditPanel'
import { JobHistoryPanel } from './JobHistoryPanel'
import { StatusBadge } from './StatusBadge'
import { TransitionButton } from './TransitionButton'

type Tab = 'history' | 'audit' | 'stream'

export function JobDetailPanel({
  jobId,
  onClose,
  onJobDeleted,
}: {
  jobId: string | null
  onClose: () => void
  onJobDeleted?: (id: string) => void
}) {
  const [tab, setTab] = useState<Tab>('history')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const { ready } = useSession()
  const removeCondition = useRemoveCondition()
  const deleteJob = useDeleteJob()
  const { data: job, isLoading, isError, refetch } = useQuery({
    queryKey: ['job', jobId] as const,
    queryFn: () => getJob(jobId as string),
    enabled: ready && Boolean(jobId),
    staleTime: 10_000,
    refetchOnMount: true,
  })

  useEffect(() => {
    setTab('history')
    setConfirmingDelete(false)
  }, [jobId])

  if (!jobId) {
    return (
      <div
        className="flex min-h-0 min-w-0 flex-1 items-center justify-center"
        style={{ background: 'var(--surface)' }}
      >
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Select a job to view details
        </p>
      </div>
    )
  }

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      style={{ background: 'var(--surface)' }}
    >
      <div className="flex h-12 shrink-0 items-center gap-3 border-b px-5" style={{ borderColor: 'var(--border-subtle)' }}>
        <button
          type="button"
          onClick={onClose}
          className="flex h-6 w-6 items-center justify-center rounded-md"
          style={{ color: 'var(--text-muted)' }}
          aria-label="Close detail panel"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => window.open(`/jobs/${jobId}`, '_blank', 'noopener')}
          className="flex h-6 w-6 items-center justify-center rounded-md"
          style={{ color: 'var(--text-muted)' }}
          title="Open in new tab"
          aria-label="Open job details in new tab"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
            />
          </svg>
        </button>
        <div className="h-4 w-px" style={{ background: 'var(--border)' }} />
        <span className="flex-1 truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
          {job?.name ?? '-'}
        </span>
      </div>

      {isLoading ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="h-24 shrink-0 border-b px-5 py-4 animate-pulse" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between gap-3">
              <div className="h-4 w-40 rounded" style={{ background: 'var(--surface-raised)' }} />
              <div className="h-6 w-20 rounded-full" style={{ background: 'var(--surface-raised)' }} />
            </div>
            <div className="mt-2 h-3 w-[60%] rounded" style={{ background: 'var(--border-subtle)' }} />
          </div>
          <div
            className="shrink-0 border-b px-5 py-2 animate-pulse"
            style={{ minHeight: '40px', maxHeight: '80px', overflow: 'hidden', borderColor: 'var(--border-subtle)' }}
          >
            <div className="h-5 w-20 rounded" style={{ background: 'var(--surface-raised)' }} />
          </div>
          <div className="flex h-12 shrink-0 items-center gap-2 border-b px-5 animate-pulse" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="h-7 w-24 rounded-md" style={{ background: 'var(--surface-raised)' }} />
            <div className="h-7 w-28 rounded-md" style={{ background: 'var(--surface-raised)' }} />
          </div>
          <div className="grid h-14 shrink-0 grid-cols-3 border-b px-5 animate-pulse" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="h-8 rounded" style={{ background: 'var(--border-subtle)' }} />
            <div className="h-8 rounded" style={{ background: 'var(--border-subtle)' }} />
            <div className="h-8 rounded" style={{ background: 'var(--border-subtle)' }} />
          </div>
          <div className="flex h-10 shrink-0 items-end gap-1 border-b px-5" style={{ borderColor: 'var(--border-subtle)' }}>
            {[
              { id: 'history' as const, label: 'History', testId: `view-history-btn-${jobId}` },
              { id: 'audit' as const, label: 'Audit Log', testId: `view-audit-btn-${jobId}` },
              { id: 'stream' as const, label: 'Live', testId: `view-stream-btn-${jobId}` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={t.testId}
                onClick={() => setTab(t.id)}
                className="h-8 rounded-t-md border-b-2 px-3 text-xs font-medium"
                style={{
                  borderBottomColor: tab === t.id ? 'var(--accent)' : 'transparent',
                  color: tab === t.id ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="scrollbar-app flex-1 space-y-2 overflow-auto p-5">
            {tab === 'history' ? <JobHistoryPanel jobId={jobId} /> : null}
            {tab === 'audit' ? <JobAuditPanel jobId={jobId} /> : null}
            {tab === 'stream' ? <EventStreamFeed jobId={jobId} /> : null}
          </div>
        </div>
      ) : null}

      {!isLoading && isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Failed to load job
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="rounded-md px-3 py-1.5 text-xs"
            style={{ border: '1px solid var(--border)', background: 'var(--surface-raised)', color: 'var(--text-secondary)' }}
          >
            Retry
          </button>
        </div>
      ) : null}

      {job && !isLoading ? (
        <>
          <div className="flex h-24 shrink-0 flex-col justify-center gap-1 border-b px-5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex-1 truncate text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                {job.name}
              </h2>
              <StatusBadge status={job.lifecycle_status} id={job.id} withTestId={false} />
            </div>
            <p className="font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
              {job.id}
            </p>
          </div>
          <div
            className="scrollbar-app shrink-0 border-b px-5 py-[10px] flex flex-wrap content-start items-center gap-2"
            style={{
              minHeight: '40px',
              maxHeight: '80px',
              overflowY: 'auto',
              overflowX: 'hidden',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(job.active_conditions ?? []).length ? (
              (job.active_conditions ?? []).map((condition) => (
                <ConditionChip
                  key={condition}
                  condition={condition as JobCondition}
                  jobId={job.id}
                  onRemove={() => removeCondition.mutate({ id: job.id, condition })}
                />
              ))
            ) : (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No active conditions
              </span>
            )}
          </div>
          <div className="flex h-12 shrink-0 items-center gap-2 border-b px-5" style={{ borderColor: 'var(--border-subtle)' }}>
            <TransitionButton job={job} />
            <AddConditionButton job={job} />
            <div className="ml-auto">
              {confirmingDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Delete?
                  </span>
                  <button
                    type="button"
                    data-testid={`delete-job-confirm-yes-${job.id}`}
                    onClick={() => {
                      deleteJob.mutate(job.id, {
                        onSuccess: () => {
                          onJobDeleted?.(job.id)
                          onClose()
                        },
                      })
                    }}
                    className="h-7 rounded-md border px-3 text-xs"
                    style={{
                      background: 'rgba(127, 29, 29, 0.2)',
                      color: '#fca5a5',
                      border: '1px solid var(--border)',
                    }}
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(false)}
                    className="h-7 rounded-md px-2 text-xs"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid={`delete-job-btn-${job.id}`}
                  onClick={() => setConfirmingDelete(true)}
                  className="h-7 rounded-md border px-3 text-xs"
                  style={{ border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
          <div className="grid h-14 shrink-0 grid-cols-3 border-b px-5" style={{ borderColor: 'var(--border-subtle)' }}>
            <MetaCell label="Created" value={new Date(job.created_at).toLocaleString()} />
            <MetaCell label="Updated" value={new Date(job.updated_at).toLocaleString()} />
            <MetaCell label="Version" value={`v${job.version}`} mono />
          </div>
          <div className="flex h-10 shrink-0 items-end gap-1 border-b px-5" style={{ borderColor: 'var(--border-subtle)' }}>
            {[
              { id: 'history' as const, label: 'History', testId: `view-history-btn-${job.id}` },
              { id: 'audit' as const, label: 'Audit Log', testId: `view-audit-btn-${job.id}` },
              { id: 'stream' as const, label: 'Live', testId: `view-stream-btn-${job.id}` },
            ].map((t) => (
              <button
                key={t.id}
                data-testid={t.testId}
                onClick={() => setTab(t.id)}
                className="h-8 rounded-t-md border-b-2 px-3 text-xs font-medium"
                style={{
                  borderBottomColor: tab === t.id ? 'var(--accent)' : 'transparent',
                  color: tab === t.id ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="scrollbar-app flex-1 overflow-auto p-5">
            {tab === 'history' ? <JobHistoryPanel jobId={job.id} /> : null}
            {tab === 'audit' ? <JobAuditPanel jobId={job.id} /> : null}
            {tab === 'stream' ? <EventStreamFeed jobId={job.id} /> : null}
          </div>
        </>
      ) : null}
    </div>
  )
}

function MetaCell({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col justify-center gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
        {label}
      </span>
      <span className={`text-xs ${mono ? 'font-mono' : ''}`} style={{ color: 'var(--text-secondary)' }}>
        {value}
      </span>
    </div>
  )
}

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'

import { AddConditionButton } from '../components/AddConditionButton'
import { ConditionChip } from '../components/ConditionChip'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { EventStreamFeed } from '../components/EventStreamFeed'
import { JobAuditPanel } from '../components/JobAuditPanel'
import { JobHistoryPanel } from '../components/JobHistoryPanel'
import { SessionGate } from '../components/SessionGate'
import { SessionSync } from '../components/SessionSync'
import { StatusBadge } from '../components/StatusBadge'
import { ToastProvider } from '../components/Toast'
import { TransitionButton } from '../components/TransitionButton'
import { useDeleteJob, useRemoveCondition } from '../hooks/useJobMutations'
import { getJob } from '../lib/api'
import { useSession } from '../lib/SessionContext'
import type { JobCondition } from '../types/api'

type Tab = 'history' | 'audit' | 'stream'

/** Route shell: ToastProvider must wrap any hook that calls `useToast()` (e.g. mutations). */
export function JobStandalonePage() {
  return (
    <ToastProvider>
      <JobStandalonePageContent />
    </ToastProvider>
  )
}

function JobStandalonePageContent() {
  const { id } = useParams()
  const { ready } = useSession()
  const [tab, setTab] = useState<Tab>('history')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const { mutate: removeCondition } = useRemoveCondition()
  const { mutate: deleteJob } = useDeleteJob()

  const { data: job, isLoading, isError, refetch } = useQuery({
    queryKey: ['job', id],
    queryFn: () => getJob(id!),
    enabled: ready && Boolean(id),
    staleTime: 10_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  })

  return (
    <ErrorBoundary>
      <SessionGate>
        <SessionSync navigationKey={id ?? '__standalone__'} />
        <div
          className="flex min-h-screen flex-col"
          style={{ background: 'var(--bg)', color: 'var(--text-primary)' }}
        >
          {!id ? (
            <div className="p-8 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Missing job id in URL.
            </div>
          ) : null}

          {id ? (
            <header
              className="flex h-12 shrink-0 items-center gap-3 border-b px-5"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <a
                href="/"
                className="flex items-center gap-1.5 text-xs transition-colors"
                style={{ color: 'var(--text-muted)' }}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
                Dashboard
              </a>
              <div className="h-4 w-px" style={{ background: 'var(--border)' }} />
              <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
                Job Details
              </span>
              {job ? (
                <>
                  <div className="h-4 w-px" style={{ background: 'var(--border)' }} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{job.name}</span>
                </>
              ) : null}
            </header>
          ) : null}

          {id && isLoading ? (
            <div className="flex flex-1 flex-col overflow-hidden" style={{ background: 'var(--surface)' }}>
              <div className="h-24 shrink-0 animate-pulse border-b px-5 py-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="h-4 w-40 rounded" style={{ background: 'var(--surface-raised)' }} />
              </div>
            </div>
          ) : null}

          {id && isError ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Failed to load job
              </p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="rounded-md px-3 py-1.5 text-xs"
                style={{
                  background: 'var(--surface-raised)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)',
                }}
              >
                Retry
              </button>
            </div>
          ) : null}

          {id && job && !isLoading ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="shrink-0 border-b px-5 py-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {job.name}
                    </h1>
                    <p className="mt-1 font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
                      {job.id}
                    </p>
                  </div>
                  <StatusBadge status={job.lifecycle_status} id={job.id} />
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <MetaCell label="Created" value={new Date(job.created_at).toLocaleString()} />
                  <MetaCell label="Updated" value={new Date(job.updated_at).toLocaleString()} />
                  <MetaCell label="Version" value={`v${job.version}`} mono />
                </div>

                <div
                  className="scrollbar-app mt-4 flex min-h-[40px] max-h-[80px] flex-wrap content-start items-center gap-2"
                  style={{
                    overflowY: 'auto',
                    overflowX: 'hidden',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(job.active_conditions ?? []).length === 0 ? (
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      No active conditions
                    </span>
                  ) : (
                    (job.active_conditions ?? []).map((c) => (
                      <ConditionChip
                        key={c}
                        condition={c as JobCondition}
                        jobId={job.id}
                        onRemove={() =>
                          removeCondition({
                            id: job.id,
                            condition: c,
                          })
                        }
                      />
                    ))
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <TransitionButton job={job} />
                  <AddConditionButton job={job} />
                  <div className="ml-auto">
                    {confirmingDelete ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          Delete this job?
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            deleteJob(job.id, {
                              onSuccess: () => {
                                window.location.href = '/'
                              },
                            })
                          }}
                          className="h-7 rounded-md px-3 text-xs"
                          style={{
                            background: '#4c0714',
                            color: '#fca5a5',
                            border: '1px solid #7f1d1d55',
                          }}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingDelete(false)}
                          className="text-xs"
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
                        className="flex h-7 items-center gap-1.5 rounded-md px-3 text-xs"
                        style={{
                          color: 'var(--text-muted)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                          />
                        </svg>
                        Delete Job
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex h-10 shrink-0 items-end gap-1 border-b px-5" style={{ borderColor: 'var(--border-subtle)' }}>
                  {(
                    [
                      {
                        id: 'history' as Tab,
                        label: 'Status History',
                        testId: `view-history-btn-${job.id}`,
                      },
                      {
                        id: 'audit' as Tab,
                        label: 'Audit Log',
                        testId: `view-audit-btn-${job.id}`,
                      },
                      {
                        id: 'stream' as Tab,
                        label: 'Live Stream',
                        testId: `view-stream-btn-${job.id}`,
                      },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={t.testId}
                      onClick={() => setTab(t.id)}
                      className="border-b-2 px-5 py-3 text-xs font-semibold uppercase tracking-widest transition-colors"
                      style={{
                        borderBottomColor: tab === t.id ? 'var(--accent)' : 'transparent',
                        color: tab === t.id ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="scrollbar-app min-h-0 flex-1 overflow-auto p-5">
                  {tab === 'history' ? <JobHistoryPanel jobId={job.id} /> : null}
                  {tab === 'audit' ? <JobAuditPanel jobId={job.id} /> : null}
                  {tab === 'stream' ? <EventStreamFeed jobId={job.id} /> : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </SessionGate>
    </ErrorBoundary>
  )
}

function MetaCell({
  label,
  value,
  mono = false,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
        {label}
      </span>
      <span className={`text-xs ${mono ? 'font-mono' : ''}`} style={{ color: 'var(--text-secondary)' }}>
        {value}
      </span>
    </div>
  )
}

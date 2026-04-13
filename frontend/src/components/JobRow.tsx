import { memo, useCallback, useEffect, useState } from 'react'

import { useDeleteJob, useRemoveCondition } from '../hooks/useJobMutations'
import type { Job, JobCondition } from '../types/api'
import { ConditionChip } from './ConditionChip'
import { StatusBadge } from './StatusBadge'

interface JobRowProps {
  job: Job
  isDetailSelected: boolean
  isBulkSelected: boolean
  onToggleBulkSelect: () => void
  onSelect: (id: string) => void
  onJobDeleted: (id: string) => void
}

export const JobRow = memo(function JobRow({
  job,
  isDetailSelected,
  isBulkSelected,
  onToggleBulkSelect,
  onSelect,
  onJobDeleted,
}: JobRowProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const deleteJob = useDeleteJob()
  const removeCondition = useRemoveCondition()

  const handleRowClick = useCallback(() => {
    onSelect(job.id)
  }, [job.id, onSelect])

  const highlight = isDetailSelected || isBulkSelected

  useEffect(() => {
    if (isDetailSelected) {
      setConfirmingDelete(false)
    }
  }, [isDetailSelected])

  return (
    <div
      data-testid={`job-row-${job.id}`}
      className="flex h-16 w-full shrink-0 cursor-pointer items-center gap-1.5 border-b border-[var(--border-subtle)] px-2 text-left"
      style={{
        background: highlight ? 'var(--accent-muted)' : 'transparent',
        borderLeft: highlight ? '2px solid var(--accent)' : '2px solid transparent',
      }}
      role="listitem"
      onClick={handleRowClick}
    >
        <div
          className="flex w-8 shrink-0 items-center justify-center"
          onClick={(e) => {
            e.stopPropagation()
            onToggleBulkSelect()
          }}
          role="presentation"
        >
          <div
            className="flex h-4 w-4 items-center justify-center rounded border"
            style={{
              borderColor: 'var(--border)',
              background: isBulkSelected ? 'var(--accent)' : 'transparent',
            }}
          >
            {isBulkSelected ? (
              <svg className="h-2.5 w-2.5" viewBox="0 0 12 12" fill="none" aria-hidden>
                <path
                  d="M2 6l3 3 5-6"
                  stroke="white"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-0.5 pr-1">
          <p
            data-testid={`job-name-${job.id}`}
            className="truncate text-sm font-medium leading-none text-[var(--text-primary)]"
          >
            {job.name}
          </p>
          <p className="text-xs leading-none text-[var(--text-muted)]">
            {new Date(job.created_at).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        </div>
        {!isDetailSelected ? (
          <div
            className="scrollbar-app flex min-h-[28px] min-w-0 max-w-[min(220px,36vw)] shrink-0 flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden"
            style={{ color: 'var(--text-secondary)' }}
          >
            {(job.active_conditions ?? []).map((c) => (
              <ConditionChip
                key={c}
                condition={c as JobCondition}
                jobId={job.id}
                onRemove={() => removeCondition.mutate({ id: job.id, condition: c })}
              />
            ))}
          </div>
        ) : null}
        <div className="w-24 shrink-0">
          <StatusBadge status={job.lifecycle_status} id={job.id} />
        </div>
        <svg
          className="h-4 w-4 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          style={{ color: isDetailSelected ? 'var(--accent)' : 'var(--text-secondary)' }}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            window.open(`/jobs/${job.id}`, '_blank', 'noopener')
          }}
          className="shrink-0 rounded-md p-1.5 transition-colors hover:opacity-90"
          style={{ color: 'var(--text-secondary)' }}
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
        {!isDetailSelected ? (
          <div className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
            {confirmingDelete ? (
              <div className="flex items-center gap-1">
                <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  Are you sure?
                </span>
                <button
                  type="button"
                  data-testid={`delete-job-confirm-yes-${job.id}`}
                  onClick={() => {
                    deleteJob.mutate(job.id, {
                      onSuccess: () => {
                        onJobDeleted(job.id)
                        setConfirmingDelete(false)
                      },
                    })
                  }}
                  className="rounded border px-1.5 py-0.5 text-[10px]"
                  style={{
                    background: 'rgba(127, 29, 29, 0.2)',
                    color: '#fca5a5',
                    borderColor: 'var(--border)',
                  }}
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="text-[10px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid={`delete-job-btn-${job.id}`}
                onClick={() => setConfirmingDelete(true)}
                className="rounded-md border px-2 py-1 text-[10px]"
                style={{
                  borderColor: 'var(--control-border)',
                  color: 'var(--text-secondary)',
                  background: 'var(--control-bg)',
                }}
              >
                Delete
              </button>
            )}
          </div>
        ) : null}
    </div>
  )
})

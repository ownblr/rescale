import { useState } from 'react'

import { useBulkDeleteJobs, useBulkTransitionJobs } from '../hooks/useJobMutations'
import type { JobLifecycleStatus } from '../types/api'

const STATUS_OPTIONS: JobLifecycleStatus[] = [
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]

interface BulkActionBarProps {
  selectedCount: number
  selectedIds: string[]
  onClearSelection: () => void
  onBulkDeleted: () => void
  onBulkTransitioned: () => void
}

export function BulkActionBar({
  selectedCount,
  selectedIds,
  onClearSelection,
  onBulkDeleted,
  onBulkTransitioned,
}: BulkActionBarProps): JSX.Element {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [transitionStatus, setTransitionStatus] = useState('')

  const { mutate: bulkDelete, isPending: isDeleting } = useBulkDeleteJobs()
  const { mutate: bulkTransition, isPending: isTransitioning } = useBulkTransitionJobs()

  const handleDelete = (): void => {
    if (selectedIds.length === 0) return
    bulkDelete(selectedIds, {
      onSuccess: () => {
        setConfirmingDelete(false)
        onBulkDeleted()
      },
    })
  }

  const handleTransition = (): void => {
    if (selectedIds.length === 0 || !transitionStatus) return
    bulkTransition(
      { jobIds: selectedIds, toStatus: transitionStatus },
      {
        onSuccess: () => {
          setTransitionStatus('')
          onBulkTransitioned()
        },
      },
    )
  }

  const isPending = isDeleting || isTransitioning

  return (
    <div
      className="flex h-10 shrink-0 flex-wrap items-center gap-2 border-b px-4"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-raised)' }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
          {selectedCount} Selected
        </span>
        <button
          type="button"
          className="text-xs underline disabled:cursor-not-allowed disabled:no-underline"
          style={{ color: 'var(--text-muted)' }}
          onClick={onClearSelection}
          disabled={isPending || selectedCount === 0}
        >
          Clear
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <select
          value={transitionStatus}
          onChange={(e) => setTransitionStatus(e.target.value)}
          disabled={isPending || selectedCount === 0}
          className="h-7 rounded-md px-2 text-xs"
          style={{
            background: 'var(--control-bg)',
            border: '1px solid var(--control-border)',
            color: 'var(--text-primary)',
            outline: 'none',
          }}
        >
          <option value="">Transition to…</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={isPending || !transitionStatus || selectedCount === 0}
          className="h-7 rounded-md px-2 text-xs font-medium disabled:opacity-40"
          style={{ background: 'var(--accent)', color: '#fff' }}
          onClick={handleTransition}
        >
          {isTransitioning ? 'Working…' : 'Apply'}
        </button>
      </div>

      {confirmingDelete ? (
        <div className="flex items-center gap-2">
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Delete {selectedCount} jobs?
          </span>
          <button
            type="button"
            onClick={handleDelete}
            disabled={isDeleting || selectedCount === 0}
            className="h-7 rounded-md border px-2 text-xs"
            style={{
              background: 'rgba(127, 29, 29, 0.2)',
              color: '#fca5a5',
              border: '1px solid var(--border)',
            }}
          >
            {isDeleting ? 'Deleting…' : 'Confirm'}
          </button>
          <button
            type="button"
            onClick={() => setConfirmingDelete(false)}
            disabled={isDeleting}
            className="text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmingDelete(true)}
          disabled={isPending || selectedCount === 0}
          className="flex h-7 items-center gap-1.5 rounded-md border px-3 text-xs disabled:opacity-40"
          style={{
            color: '#fca5a5',
            border: '1px solid rgba(127, 29, 29, 0.33)',
          }}
        >
          Delete selected
        </button>
      )}
    </div>
  )
}

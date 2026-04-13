import { useCallback, useRef, useState } from 'react'

import { useTransitionJob } from '../hooks/useJobMutations'
import type { Job, JobLifecycleStatus } from '../types/api'

const VALID_NEXT: Record<JobLifecycleStatus, JobLifecycleStatus[]> = {
  PENDING: ['RUNNING', 'CANCELLED'],
  RUNNING: ['COMPLETED', 'FAILED', 'CANCELLED'],
  COMPLETED: [],
  FAILED: ['PENDING'],
  CANCELLED: ['PENDING'],
}

interface TransitionButtonProps {
  job: Job
}

export function TransitionButton({ job }: TransitionButtonProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const transition = useTransitionJob()
  const rootRef = useRef<HTMLDivElement>(null)

  const allowed = VALID_NEXT[job.lifecycle_status] ?? []

  const handlePick = useCallback(
    (to: JobLifecycleStatus) => {
      transition.mutate({
        id: job.id,
        to_status: to,
        version: job.version,
      })
      setOpen(false)
    },
    [job.id, job.version, transition],
  )

  const disabled = allowed.length === 0 || transition.isPending

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        data-testid={`transition-btn-${job.id}`}
        disabled={disabled}
        className="h-7 rounded-md border px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40"
        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', background: 'var(--surface-raised)' }}
        onClick={() => setOpen((o) => !o)}
      >
        Transition
      </button>
      {open && !disabled ? (
        <div
          className="absolute left-0 top-full z-20 mt-1 flex min-w-[140px] flex-col rounded-md border py-1 shadow-lg"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          {allowed.map((to) => (
            <button
              key={to}
              type="button"
              data-testid={`transition-option-${job.id}-${to}`}
              className="px-3 py-1.5 text-left text-xs"
              style={{ color: 'var(--text-primary)' }}
              onClick={() => handlePick(to)}
            >
              {to}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

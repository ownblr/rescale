import { useCallback, useState } from 'react'

import { useAddCondition } from '../hooks/useJobMutations'
import { canAddConditionsToJob } from '../lib/jobLifecycle'
import type { Job, JobCondition } from '../types/api'

const CONDITIONS: JobCondition[] = ['WARNING', 'PAUSED', 'RESOURCE_CONSTRAINED']

interface AddConditionButtonProps {
  job: Job
}

export function AddConditionButton({ job }: AddConditionButtonProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const add = useAddCondition()
  const allowed = canAddConditionsToJob(job.lifecycle_status)

  const handleAdd = useCallback(
    (condition: JobCondition) => {
      add.mutate({ id: job.id, condition })
      setOpen(false)
    },
    [add, job.id],
  )

  return (
    <div className="relative">
      <button
        type="button"
        data-testid={`add-condition-btn-${job.id}`}
        disabled={!allowed}
        title={
          allowed
            ? undefined
            : 'Conditions cannot be added when the job is completed, failed, or cancelled.'
        }
        className="h-7 rounded-md border px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
        style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', background: 'var(--surface-raised)' }}
        onClick={() => {
          if (!allowed) return
          setOpen((o) => !o)
        }}
      >
        Add condition
      </button>
      {open && allowed ? (
        <div
          className="absolute left-0 top-full z-20 mt-1 flex min-w-[160px] flex-col rounded-md border py-1 shadow-lg"
          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          {CONDITIONS.map((c) => (
            <button
              key={c}
              type="button"
              className="px-3 py-1.5 text-left text-xs"
              style={{ color: 'var(--text-primary)' }}
              onClick={() => handleAdd(c)}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

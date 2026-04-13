import { useCallback, useState } from 'react'

import { useCreateJob } from '../hooks/useJobMutations'

interface CreateJobFormProps {
  onJobCreated?: (id: string) => void
}

export function CreateJobForm({ onJobCreated }: CreateJobFormProps): JSX.Element {
  const [name, setName] = useState('')
  const [touched, setTouched] = useState(false)
  const create = useCreateJob()

  const invalid = touched && name.trim().length === 0

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      setTouched(true)
      const trimmed = name.trim()
      if (!trimmed) return
      create.mutate(
        { name: trimmed },
        {
          onSuccess: (created) => {
            setName('')
            setTouched(false)
            onJobCreated?.(created.id)
          },
        },
      )
    },
    [create, name, onJobCreated],
  )

  return (
    <form className="flex w-full flex-col gap-1" onSubmit={handleSubmit}>
      <div className="flex items-center gap-2">
        <input
          data-testid="job-name-input"
          className="h-9 min-w-0 flex-1 rounded-md border px-2 text-sm outline-none ring-0"
          style={{
            borderColor: 'var(--control-border)',
            background: 'var(--control-bg)',
            color: 'var(--text-primary)',
          }}
          placeholder="Job name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setTouched(true)}
        />
        <button
          type="submit"
          data-testid="create-job-btn"
          disabled={create.isPending}
          className="relative h-9 shrink-0 rounded-md px-3 text-sm font-medium text-white disabled:opacity-60"
          style={{ background: 'var(--accent)' }}
          onMouseEnter={(e) => {
            if (!create.isPending) e.currentTarget.style.background = 'var(--accent-hover)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'var(--accent)'
          }}
        >
          {create.isPending ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              Creating
            </span>
          ) : (
            'Create'
          )}
        </button>
      </div>
      {invalid ? (
        <span data-testid="name-validation-error" className="text-xs" style={{ color: '#fca5a5' }}>
          Name is required
        </span>
      ) : null}
    </form>
  )
}

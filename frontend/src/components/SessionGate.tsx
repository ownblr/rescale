import { type ReactNode } from 'react'

import { useSession } from '../lib/SessionContext'

export function SessionGate({ children }: { children: ReactNode }): JSX.Element {
  const { ready, error, refresh } = useSession()

  if (!ready) {
    return (
      <div
        className="flex h-screen flex-col items-center justify-center gap-3"
        style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
      >
        <p className="text-sm">{error ?? 'Connecting…'}</p>
        {error ? (
          <button
            type="button"
            className="rounded-md px-3 py-1.5 text-xs"
            style={{ border: '1px solid var(--border)', background: 'var(--surface-raised)' }}
            onClick={() => void refresh()}
          >
            Retry
          </button>
        ) : null}
      </div>
    )
  }

  return <>{children}</>
}

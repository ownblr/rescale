import { useEffect, useRef } from 'react'

import { initSession } from '../lib/api'
import { useSession } from '../lib/SessionContext'

interface SessionSyncProps {
  /** Call `GET /session/` when this value changes (replacing React Router pathname). */
  navigationKey: string
}

/**
 * When the user moves between list vs job detail (or switches jobs), re-call
 * `GET /session/` so Django refreshes the CSRF cookie and axios stays aligned.
 */
export function SessionSync({ navigationKey }: SessionSyncProps): null {
  const { refreshSession } = useSession()
  const prevKey = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (prevKey.current === undefined) {
      prevKey.current = navigationKey
      return
    }
    if (prevKey.current === navigationKey) {
      return
    }
    prevKey.current = navigationKey

    let cancelled = false
    void (async () => {
      try {
        const res = await initSession()
        if (!cancelled) {
          refreshSession(res.client_id)
        }
      } catch {
        // Next API call may 403; axios interceptor will retry initSession.
      }
    })()

    return () => {
      cancelled = true
    }
  }, [navigationKey, refreshSession])

  return null
}

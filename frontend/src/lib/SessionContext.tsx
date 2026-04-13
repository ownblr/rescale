import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { initSession } from './api'
import { setClientId as setModuleClientId } from './session'

export interface SessionContextValue {
  clientId: string
  ready: boolean
  error: string | null
  refresh: () => Promise<void>
  /** After route-level `initSession` (SessionSync); syncs module + React state. */
  refreshSession: (id: string) => void
}

const SessionContext = createContext<SessionContextValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }): JSX.Element {
  const [clientId, setClientIdState] = useState('')
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refreshSession = useCallback((id: string) => {
    setModuleClientId(id)
    setClientIdState(id)
  }, [])

  const refreshRef = useRef<() => Promise<void>>(async () => {
    await Promise.resolve()
  })

  refreshRef.current = async () => {
    try {
      setError(null)
      const { client_id } = await initSession()
      setModuleClientId(client_id)
      setClientIdState(client_id)
      setReady(true)
    } catch {
      setReady(false)
      setError('Failed to establish session. Retrying...')
      window.setTimeout(() => {
        void refreshRef.current()
      }, 3000)
    }
  }

  const refresh = useCallback(async () => {
    await refreshRef.current()
  }, [])

  useEffect(() => {
    void refreshRef.current()
  }, [])

  const value: SessionContextValue = {
    clientId,
    ready,
    error,
    refresh,
    refreshSession,
  }

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext)
  if (!ctx) {
    throw new Error('useSession must be used within SessionProvider')
  }
  return ctx
}

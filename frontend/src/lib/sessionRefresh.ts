/**
 * Session refresh without importing `initSession` from `./api` (avoids circular
 * dependency with the axios response interceptor in api.ts).
 */
import { parseWithSchema, sessionSchema } from './schemas'
import { setClientId } from './session'

export async function refreshSessionAfterForbidden(): Promise<void> {
  const res = await fetch('/api/session/', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) {
    throw new Error('Session refresh failed')
  }
  const data: unknown = await res.json()
  const parsed = parseWithSchema(sessionSchema, data, 'refreshSessionAfterForbidden')
  setClientId(parsed.client_id)
}

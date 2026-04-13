/**
 * UUID-like id that works in non-secure contexts (e.g. http://frontend in Docker).
 * crypto.randomUUID() is only available in secure contexts (HTTPS or localhost).
 */
export function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID()
    } catch {
      // Some environments throw despite typeof check
    }
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
}

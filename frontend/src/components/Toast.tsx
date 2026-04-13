import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

type ToastKind = 'error' | 'success' | 'info'

interface ToastItem {
  id: string
  message: string
  kind: ToastKind
}

interface ToastContextValue {
  addToast: (message: string, kind: ToastKind) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider')
  }
  return ctx
}

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [items, setItems] = useState<ToastItem[]>([])

  const addToast = useCallback((message: string, kind: ToastKind) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    setItems((prev) => [...prev, { id, message, kind }])
    window.setTimeout(() => {
      setItems((prev) => prev.filter((t) => t.id !== id))
    }, 6000)
  }, [])

  const value = useMemo(() => ({ addToast }), [addToast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2">
        {items.map((t) => (
          <div
            key={t.id}
            data-testid={t.kind === 'error' ? 'error-toast' : undefined}
            className="pointer-events-auto rounded-md border px-3 py-2 text-sm shadow-lg"
            style={{
              background: 'var(--surface-raised)',
              borderColor: 'var(--border)',
              color:
                t.kind === 'error'
                  ? '#fca5a5'
                  : t.kind === 'info'
                    ? '#93c5fd'
                    : 'var(--text-primary)',
            }}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

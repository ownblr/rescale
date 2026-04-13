import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary', error, info)
  }

  render(): ReactNode {
    if (this.state.hasError && this.state.error) {
      return (
        <div
          className="flex h-screen flex-col items-center justify-center gap-3 p-6 text-center"
          style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
        >
          <p data-testid="error-boundary-fallback" className="text-sm">
            Something went wrong. Refresh the page to try again.
          </p>
          <p className="max-w-md text-xs">{this.state.error.message}</p>
          <button
            type="button"
            className="rounded-md px-3 py-1.5 text-xs"
            style={{ border: '1px solid var(--border)', background: 'var(--surface-raised)' }}
            onClick={() => window.location.reload()}
            aria-label="Reload page"
          >
            Reload
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

interface HeaderProps {
  totalCount: number | undefined
  isLoading: boolean
}

export function Header({ totalCount, isLoading }: HeaderProps): JSX.Element {
  return (
    <header
      className="flex h-12 shrink-0 items-center justify-between border-b px-5"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface)' }}
    >
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          Jobs
        </span>
      </div>
      <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
        {isLoading || totalCount === undefined ? (
          <span className="inline-block h-3 w-16 animate-pulse rounded" style={{ background: 'var(--surface-raised)' }} />
        ) : (
          <>{totalCount.toLocaleString()} jobs</>
        )}
      </div>
    </header>
  )
}

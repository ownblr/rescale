import { useEffect, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

import type { Job } from '../types/api'
import { JobRow } from './JobRow'

interface JobVirtualListProps {
  jobs: Job[]
  selectedJobId: string | null
  selectedIds: Set<string>
  onSelectJob: (id: string) => void
  onToggleSelect: (id: string) => void
  onJobDeleted: (id: string) => void
  hasNextPage: boolean
  fetchNextPage: () => void
  isFetchingNextPage: boolean
  isLoading: boolean
  isError: boolean
  onRetry: () => void
}

/** Fixed row height for virtualizer; chips scroll horizontally inside the row. */
const ROW_H = 64

export function JobVirtualList({
  jobs,
  selectedJobId,
  selectedIds,
  onSelectJob,
  onToggleSelect,
  onJobDeleted,
  hasNextPage,
  fetchNextPage,
  isFetchingNextPage,
  isLoading,
  isError,
  onRetry,
}: JobVirtualListProps): JSX.Element {
  const parentRef = useRef<HTMLDivElement>(null)

  const virtualizer = useVirtualizer({
    count: jobs.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_H,
    overscan: 8,
  })

  const items = virtualizer.getVirtualItems()
  const lastIdx = items[items.length - 1]?.index ?? -1

  useEffect(() => {
    if (lastIdx < 0) return
    if (lastIdx >= jobs.length - 5 && hasNextPage && !isFetchingNextPage) {
      fetchNextPage()
    }
  }, [lastIdx, jobs.length, hasNextPage, isFetchingNextPage, fetchNextPage])

  if (isLoading && jobs.length === 0) {
    return (
      <div
        data-testid="job-list"
        className="h-full overflow-hidden"
        style={{ background: 'var(--surface)' }}
        role="list"
      >
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="flex h-16 w-full shrink-0 animate-pulse items-center gap-2 border-b px-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="h-4 w-8 shrink-0 rounded" style={{ background: 'var(--border-subtle)' }} />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3 w-[66%] rounded" style={{ background: 'var(--surface-raised)' }} />
              <div className="h-2 w-[33%] rounded" style={{ background: 'var(--border-subtle)' }} />
            </div>
            <div className="h-5 w-16 rounded-full" style={{ background: 'var(--surface-raised)' }} />
            <div className="h-4 w-4 rounded" style={{ background: 'var(--border-subtle)' }} />
          </div>
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div
        data-testid="job-list"
        className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center"
        style={{ background: 'var(--surface)', color: 'var(--text-secondary)' }}
      >
        <p className="text-sm">Could not load jobs.</p>
        <button
          type="button"
          className="rounded-md px-3 py-1.5 text-xs"
          style={{ border: '1px solid var(--border)', background: 'var(--surface-raised)' }}
          onClick={() => void onRetry()}
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <div
      ref={parentRef}
      data-testid="job-list"
      className="scrollbar-app h-full overflow-auto"
      style={{ background: 'var(--surface)' }}
      role="list"
    >
      <div
        className="relative w-full"
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {items.map((vi) => {
          const job = jobs[vi.index]
          if (!job) return null
          return (
            <div
              key={job.id}
              className="absolute left-0 top-0 w-full"
              style={{ height: vi.size, transform: `translateY(${vi.start}px)` }}
            >
              <JobRow
                job={job}
                isDetailSelected={selectedJobId === job.id}
                isBulkSelected={selectedIds.has(job.id)}
                onToggleBulkSelect={() => onToggleSelect(job.id)}
                onSelect={onSelectJob}
                onJobDeleted={onJobDeleted}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

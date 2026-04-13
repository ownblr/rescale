import { useCallback, useEffect, useState, type MutableRefObject } from 'react'

import type { JobListFilters } from '../hooks/useJobs'
import type { Job } from '../types/api'
import { BulkActionBar } from './BulkActionBar'
import { CreateJobForm } from './CreateJobForm'
import { FilterBar } from './FilterBar'
import { JobVirtualList } from './JobVirtualList'

interface JobListPanelProps {
  selectedJobId: string | null
  onSelectJob: (id: string) => void
  onJobCreated: (id: string) => void
  filters: JobListFilters
  onFiltersChange: (next: JobListFilters) => void
  jobs: Job[]
  totalCount: number | undefined
  hasNextPage: boolean
  fetchNextPage: () => void
  isFetchingNextPage: boolean
  isLoading: boolean
  isError: boolean
  refetch: () => void
  jobDeletedRef: MutableRefObject<(id: string) => void>
  /** Called after a job is removed (detail panel or row delete). */
  onJobDeletedSideEffect?: (id: string) => void
}

export function JobListPanel({
  selectedJobId,
  onSelectJob,
  onJobCreated,
  filters,
  onFiltersChange,
  jobs,
  totalCount,
  hasNextPage,
  fetchNextPage,
  isFetchingNextPage,
  isLoading,
  isError,
  refetch,
  jobDeletedRef,
  onJobDeletedSideEffect,
}: JobListPanelProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }, [])

  const selectAll = useCallback(() => {
    setSelectedIds(new Set((jobs ?? []).map((j) => j.id)))
  }, [jobs])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  const jobList = jobs ?? []
  const isAllSelected = jobList.length > 0 && selectedIds.size === jobList.length

  const toggleSelectAll = useCallback(() => {
    if (isAllSelected) {
      clearSelection()
    } else {
      selectAll()
    }
  }, [isAllSelected, clearSelection, selectAll])

  const handleJobDeleted = useCallback(
    (id: string) => {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      onJobDeletedSideEffect?.(id)
    },
    [onJobDeletedSideEffect],
  )

  useEffect(() => {
    jobDeletedRef.current = handleJobDeleted
  }, [handleJobDeleted, jobDeletedRef])

  return (
    <div
      className="flex h-full min-h-0 w-[33.333%] min-w-[280px] max-w-[42%] shrink-0 flex-col overflow-hidden border-r"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div
        className="flex h-16 shrink-0 items-center border-b px-4"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface)' }}
      >
        <CreateJobForm onJobCreated={onJobCreated} />
      </div>

      <div
        className="flex h-12 shrink-0 items-center gap-2 border-b px-4"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface)' }}
      >
        <FilterBar filters={filters} onChange={onFiltersChange} />
      </div>

      <div className="shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <BulkActionBar
          selectedCount={selectedIds.size}
          selectedIds={Array.from(selectedIds)}
          onClearSelection={clearSelection}
          onBulkDeleted={clearSelection}
          onBulkTransitioned={clearSelection}
        />
      </div>

      <div
        className="flex h-8 shrink-0 items-center gap-2 border-b px-2"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface)' }}
      >
        <div
          className="flex w-8 shrink-0 items-center justify-center"
          onClick={(e) => {
            e.preventDefault()
            toggleSelectAll()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              toggleSelectAll()
            }
          }}
          role="button"
          tabIndex={0}
        >
          <div
            className="flex h-4 w-4 items-center justify-center rounded border"
            style={{
              borderColor: 'var(--border)',
              background: isAllSelected ? 'var(--accent)' : 'transparent',
            }}
          >
            {isAllSelected ? (
              <svg className="h-2.5 w-2.5" viewBox="0 0 12 12" fill="none" aria-hidden>
                <path
                  d="M2 6l3 3 5-6"
                  stroke="white"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
            {!isAllSelected && selectedIds.size > 0 ? (
              <div className="h-0.5 w-2.5 rounded" style={{ background: 'var(--accent)' }} />
            ) : null}
          </div>
        </div>
        <span className="flex-1 text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
          Job
        </span>
        <span className="w-24 text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
          Status
        </span>
        <span className="w-8" />
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <JobVirtualList
          jobs={jobList}
          selectedJobId={selectedJobId}
          selectedIds={selectedIds}
          onSelectJob={onSelectJob}
          onToggleSelect={toggleSelect}
          onJobDeleted={handleJobDeleted}
          hasNextPage={hasNextPage}
          fetchNextPage={fetchNextPage}
          isFetchingNextPage={isFetchingNextPage}
          isLoading={isLoading}
          isError={isError}
          onRetry={refetch}
        />
      </div>

      <div
        className="flex h-8 shrink-0 items-center justify-between border-t px-4"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface)' }}
      >
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {isLoading && totalCount === undefined ? (
            <span
              className="inline-block h-3 w-24 animate-pulse rounded"
              style={{ background: 'var(--surface-raised)' }}
            />
          ) : (
            <>
              {jobList.length} / {(totalCount ?? 0).toLocaleString()}
            </>
          )}
        </span>
        <div className="h-3 w-3">
          {isFetchingNextPage ? (
            <div
              className="h-3 w-3 animate-spin rounded-full border border-t-transparent"
              style={{ borderColor: 'var(--text-muted)' }}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}

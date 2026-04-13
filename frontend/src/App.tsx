import { useCallback, useRef, useState } from 'react'

import { ErrorBoundary } from './components/ErrorBoundary'
import { Header } from './components/Header'
import { JobDetailPanel } from './components/JobDetailPanel'
import { JobListPanel } from './components/JobListPanel'
import { SessionGate } from './components/SessionGate'
import { SessionSync } from './components/SessionSync'
import { ToastProvider } from './components/Toast'
import { type JobListFilters, useJobs } from './hooks/useJobs'

export default function App() {
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [filters, setFilters] = useState<JobListFilters>({ sort: 'created_at_desc' })
  const {
    jobs,
    totalCount,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isLoading,
    isError,
    refetch,
  } = useJobs(filters)

  const handleSelectJob = useCallback((id: string) => {
    setSelectedJobId(id)
  }, [])

  const handleCloseDetail = useCallback(() => {
    setSelectedJobId(null)
  }, [])

  const jobDeletedRef = useRef<(id: string) => void>(() => {})

  const sessionNavKey = selectedJobId ?? '__list__'

  return (
    <ToastProvider>
      <ErrorBoundary>
        <SessionGate>
          <SessionSync navigationKey={sessionNavKey} />
          <div className="flex h-screen flex-col overflow-hidden" style={{ background: 'var(--bg)' }}>
            <Header totalCount={totalCount} isLoading={isLoading} />
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              <JobListPanel
                selectedJobId={selectedJobId}
                onSelectJob={handleSelectJob}
                onJobCreated={handleSelectJob}
                filters={filters}
                onFiltersChange={setFilters}
                jobs={jobs}
                totalCount={totalCount}
                hasNextPage={hasNextPage}
                fetchNextPage={fetchNextPage}
                isFetchingNextPage={isFetchingNextPage}
                isLoading={isLoading}
                isError={isError}
                refetch={refetch}
                jobDeletedRef={jobDeletedRef}
                onJobDeletedSideEffect={(id) => {
                  if (selectedJobId === id) {
                    setSelectedJobId(null)
                  }
                }}
              />
              <JobDetailPanel
                jobId={selectedJobId}
                onClose={handleCloseDetail}
                onJobDeleted={(id) => jobDeletedRef.current(id)}
              />
            </div>
          </div>
        </SessionGate>
      </ErrorBoundary>
    </ToastProvider>
  )
}

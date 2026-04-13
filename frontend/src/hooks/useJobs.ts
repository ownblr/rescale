import { useInfiniteQuery } from '@tanstack/react-query'

import { listJobs } from '../lib/api'
import { useSession } from '../lib/SessionContext'
import type { Job } from '../types/api'

export interface JobListFilters {
  lifecycle_status?: string
  condition?: string
  sort?: string
}

export function useJobs(filters: JobListFilters): {
  jobs: Job[]
  fetchNextPage: () => void
  hasNextPage: boolean
  isFetchingNextPage: boolean
  isLoading: boolean
  isPending: boolean
  isError: boolean
  error: unknown
  totalCount: number | undefined
  refetch: () => void
} {
  const { ready } = useSession()

  const query = useInfiniteQuery({
    queryKey: ['jobs', filters] as const,
    queryFn: ({ pageParam }) =>
      listJobs({
        cursor: pageParam as string | undefined,
        page_size: 50,
        lifecycle_status: filters.lifecycle_status,
        condition: filters.condition,
        sort: filters.sort,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage?.pagination?.next_cursor ?? undefined,
    enabled: ready,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  })

  const jobs: Job[] =
    query.data?.pages?.flatMap((p) => p?.data ?? []) ?? []

  const totalCount = query.data?.pages?.[0]?.pagination?.total_count

  return {
    jobs,
    fetchNextPage: () => {
      void query.fetchNextPage()
    },
    hasNextPage: query.hasNextPage ?? false,
    isFetchingNextPage: query.isFetchingNextPage,
    isLoading: query.isLoading,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error ?? null,
    totalCount,
    refetch: () => {
      void query.refetch()
    },
  }
}

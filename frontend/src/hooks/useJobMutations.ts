import {
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query'
import { type AxiosError } from 'axios'

import { useToast } from '../components/Toast'
import {
  addCondition,
  bulkDeleteJobs,
  bulkTransitionJobs,
  createJob,
  deleteJob,
  generateIdempotencyKey,
  removeCondition,
  transitionJob,
} from '../lib/api'
import { useSession } from '../lib/SessionContext'
import type {
  Job,
  JobCondition,
  JobDetail,
  JobLifecycleStatus,
  PaginatedResponse,
} from '../types/api'

const pendingJobIds = new Set<string>()

export function isJobPending(id: string): boolean {
  return pendingJobIds.has(id)
}

function patchInfiniteJobs(
  old: InfiniteData<PaginatedResponse<Job>> | undefined,
  patchPage: (page: PaginatedResponse<Job>) => PaginatedResponse<Job>,
): InfiniteData<PaginatedResponse<Job>> | undefined {
  if (!old || !Array.isArray(old.pages)) return old
  return {
    ...old,
    pages: old.pages.map(patchPage),
  }
}

function getErrorMessage(err: unknown): string {
  if (!err || typeof err !== 'object') return 'Unknown error'
  const e = err as Record<string, unknown>
  if (
    e.apiError &&
    typeof e.apiError === 'object' &&
    e.apiError !== null
  ) {
    const apiErr = e.apiError as Record<string, unknown>
    return (apiErr.message as string) ?? 'Request failed'
  }
  const ax = err as AxiosError
  return ax.apiError?.message ?? ax.message ?? 'Request failed'
}

export function useCreateJob() {
  const { ready, clientId } = useSession()
  const queryClient = useQueryClient()
  const { addToast } = useToast()

  return useMutation({
    mutationFn: async ({ name }: { name: string }) => {
      if (!ready) throw new Error('Session not ready')
      return createJob({
        name,
        idempotency_key: generateIdempotencyKey(clientId, 'create'),
      })
    },
    onSuccess: (created) => {
      queryClient.setQueriesData<InfiniteData<PaginatedResponse<Job>>>(
        { queryKey: ['jobs'] },
        (old) => {
          if (!old || !Array.isArray(old.pages) || old.pages.length === 0) return old
          const first = old.pages[0]
          if (!first) return old
          const rest = old.pages.slice(1)
          const firstData = first.data ?? []
          if (firstData.some((j) => j.id === created.id)) return old
          return {
            ...old,
            pages: [
              {
                ...first,
                data: [created, ...firstData],
                pagination: {
                  ...first.pagination,
                  total_count: (first.pagination?.total_count ?? 0) + 1,
                },
              },
              ...rest,
            ],
          }
        },
      )
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
    onError: (err: unknown) => {
      addToast(getErrorMessage(err), 'error')
    },
  })
}

export function useTransitionJob() {
  const { ready, clientId } = useSession()
  const queryClient = useQueryClient()
  const { addToast } = useToast()

  return useMutation({
    mutationFn: async (vars: {
      id: string
      to_status: JobLifecycleStatus
      version: number
      notes?: string
    }) => {
      if (!ready) throw new Error('Session not ready')
      return transitionJob(vars.id, {
        to_status: vars.to_status,
        version: vars.version,
        notes: vars.notes,
        idempotency_key: generateIdempotencyKey(
          clientId,
          `transition-${vars.id}`,
        ),
      })
    },
    onMutate: async (vars) => {
      pendingJobIds.add(vars.id)
      await queryClient.cancelQueries({ queryKey: ['jobs'] })
      await queryClient.cancelQueries({ queryKey: ['job', vars.id] })
      const previousJobs = queryClient.getQueriesData<
        InfiniteData<PaginatedResponse<Job>>
      >({ queryKey: ['jobs'] })
      const previousJob = queryClient.getQueryData<JobDetail>(['job', vars.id])

      const patchJob = (j: Job): Job =>
        j.id === vars.id
          ? {
              ...j,
              lifecycle_status: vars.to_status,
              version: j.version + 1,
            }
          : j

      queryClient.setQueriesData<InfiniteData<PaginatedResponse<Job>>>(
        { queryKey: ['jobs'] },
        (old) =>
          patchInfiniteJobs(old, (p) => ({
            ...p,
            data: (p.data ?? []).map(patchJob),
          })),
      )

      queryClient.setQueryData<JobDetail>(['job', vars.id], (old) => {
        if (!old) return old
        return {
          ...old,
          lifecycle_status: vars.to_status,
          version: old.version + 1,
        }
      })

      return { previousJobs, previousJob }
    },
    onError: (err: unknown, vars, ctx) => {
      addToast(getErrorMessage(err), 'error')
      if (ctx?.previousJobs) {
        for (const [key, data] of ctx.previousJobs) {
          queryClient.setQueryData(key, data)
        }
      }
      if (ctx?.previousJob !== undefined) {
        queryClient.setQueryData(['job', vars.id], ctx.previousJob)
      }
    },
    onSettled: (_d, _e, vars) => {
      pendingJobIds.delete(vars.id)
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      void queryClient.invalidateQueries({ queryKey: ['job', vars.id] })
    },
  })
}

export function useAddCondition() {
  const { ready } = useSession()
  const queryClient = useQueryClient()
  const { addToast } = useToast()

  return useMutation({
    mutationFn: async (vars: {
      id: string
      condition: JobCondition
      notes?: string
    }) => {
      if (!ready) throw new Error('Session not ready')
      return addCondition(vars.id, {
        condition: vars.condition,
        notes: vars.notes,
      })
    },
    onMutate: async (vars) => {
      pendingJobIds.add(vars.id)
      await queryClient.cancelQueries({ queryKey: ['jobs'] })
      await queryClient.cancelQueries({ queryKey: ['job', vars.id] })
      const previousJobs = queryClient.getQueriesData<
        InfiniteData<PaginatedResponse<Job>>
      >({ queryKey: ['jobs'] })
      const previousJob = queryClient.getQueryData<JobDetail>(['job', vars.id])

      const now = new Date().toISOString()
      const patchJob = (j: Job): Job => {
        if (j.id !== vars.id) return j
        const ac = j.active_conditions ?? []
        if (ac.includes(vars.condition)) return j
        return {
          ...j,
          version: j.version + 1,
          active_conditions: [...ac, vars.condition],
          active_condition_details: [
            ...(j.active_condition_details ?? []),
            {
              id: `temp-${vars.condition}`,
              job_id: j.id,
              category: 'CONDITION' as const,
              status_type: vars.condition,
              is_active: true,
              timestamp: now,
              notes: vars.notes ?? '',
            },
          ],
        }
      }

      queryClient.setQueriesData<InfiniteData<PaginatedResponse<Job>>>(
        { queryKey: ['jobs'] },
        (old) =>
          patchInfiniteJobs(old, (p) => ({
            ...p,
            data: (p.data ?? []).map(patchJob),
          })),
      )

      queryClient.setQueryData<JobDetail>(['job', vars.id], (old) => {
        if (!old) return old
        const patched = patchJob(old)
        return { ...old, ...patched }
      })

      return { previousJobs, previousJob }
    },
    onError: (err: unknown, vars, ctx) => {
      addToast(getErrorMessage(err), 'error')
      if (ctx?.previousJobs) {
        for (const [key, data] of ctx.previousJobs) {
          queryClient.setQueryData(key, data)
        }
      }
      if (ctx?.previousJob !== undefined) {
        queryClient.setQueryData(['job', vars.id], ctx.previousJob)
      }
    },
    onSettled: (_d, _e, vars) => {
      pendingJobIds.delete(vars.id)
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      void queryClient.invalidateQueries({ queryKey: ['job', vars.id] })
    },
  })
}

export function useRemoveCondition() {
  const { ready } = useSession()
  const queryClient = useQueryClient()
  const { addToast } = useToast()

  return useMutation({
    mutationFn: async (vars: { id: string; condition: JobCondition }) => {
      if (!ready) throw new Error('Session not ready')
      return removeCondition(vars.id, { condition: vars.condition })
    },
    onMutate: async (vars) => {
      pendingJobIds.add(vars.id)
      await queryClient.cancelQueries({ queryKey: ['jobs'] })
      await queryClient.cancelQueries({ queryKey: ['job', vars.id] })
      const previousJobs = queryClient.getQueriesData<
        InfiniteData<PaginatedResponse<Job>>
      >({ queryKey: ['jobs'] })
      const previousJob = queryClient.getQueryData<JobDetail>(['job', vars.id])

      const patchJob = (j: Job): Job => {
        if (j.id !== vars.id) return j
        return {
          ...j,
          version: j.version + 1,
          active_conditions: (j.active_conditions ?? []).filter((c) => c !== vars.condition),
          active_condition_details: (j.active_condition_details ?? []).filter(
            (d) => d.status_type !== vars.condition,
          ),
        }
      }

      queryClient.setQueriesData<InfiniteData<PaginatedResponse<Job>>>(
        { queryKey: ['jobs'] },
        (old) =>
          patchInfiniteJobs(old, (p) => ({
            ...p,
            data: (p.data ?? []).map(patchJob),
          })),
      )

      queryClient.setQueryData<JobDetail>(['job', vars.id], (old) => {
        if (!old) return old
        const patched = patchJob(old)
        return { ...old, ...patched }
      })

      return { previousJobs, previousJob }
    },
    onError: (err: unknown, vars, ctx) => {
      addToast(getErrorMessage(err), 'error')
      if (ctx?.previousJobs) {
        for (const [key, data] of ctx.previousJobs) {
          queryClient.setQueryData(key, data)
        }
      }
      if (ctx?.previousJob !== undefined) {
        queryClient.setQueryData(['job', vars.id], ctx.previousJob)
      }
    },
    onSettled: (_d, _e, vars) => {
      pendingJobIds.delete(vars.id)
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
      void queryClient.invalidateQueries({ queryKey: ['job', vars.id] })
    },
  })
}

export function useDeleteJob() {
  const { ready } = useSession()
  const queryClient = useQueryClient()
  const { addToast } = useToast()

  return useMutation({
    mutationFn: async (id: string) => {
      if (!ready) throw new Error('Session not ready')
      await deleteJob(id)
    },
    onMutate: async (id) => {
      pendingJobIds.add(id)
      await queryClient.cancelQueries({ queryKey: ['jobs'] })
      const previousJobs = queryClient.getQueriesData<
        InfiniteData<PaginatedResponse<Job>>
      >({ queryKey: ['jobs'] })
      const previousJob = queryClient.getQueryData<JobDetail>(['job', id])

      queryClient.setQueriesData<InfiniteData<PaginatedResponse<Job>>>(
        { queryKey: ['jobs'] },
        (old) =>
          patchInfiniteJobs(old, (p) => ({
            ...p,
            data: (p.data ?? []).filter((j) => j.id !== id),
          })),
      )
      queryClient.removeQueries({ queryKey: ['job', id] })

      return { previousJobs, previousJob }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
    onError: (err: unknown, id, ctx) => {
      addToast(getErrorMessage(err), 'error')
      if (ctx?.previousJobs) {
        for (const [key, data] of ctx.previousJobs) {
          queryClient.setQueryData(key, data)
        }
      }
      if (ctx?.previousJob !== undefined) {
        queryClient.setQueryData(['job', id], ctx.previousJob)
      }
    },
    onSettled: (_d, _e, id) => {
      pendingJobIds.delete(id)
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
  })
}

export function useBulkDeleteJobs() {
  const { ready } = useSession()
  const { addToast } = useToast()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (jobIds: string[]) => {
      if (!ready) throw new Error('Session not ready')
      return bulkDeleteJobs(jobIds)
    },
    onMutate: async (jobIds: string[]) => {
      await queryClient.cancelQueries({ queryKey: ['jobs'] })
      const previous = queryClient.getQueriesData<
        InfiniteData<PaginatedResponse<Job>>
      >({ queryKey: ['jobs'] })
      queryClient.setQueriesData<InfiniteData<PaginatedResponse<Job>>>(
        { queryKey: ['jobs'] },
        (old) =>
          patchInfiniteJobs(old, (p) => ({
            ...p,
            data: (p.data ?? []).filter((j) => !jobIds.includes(j.id)),
          })),
      )
      return { previous }
    },
    onError: (_err, _ids, context) => {
      if (context?.previous) {
        for (const [key, data] of context.previous) {
          queryClient.setQueryData(key, data)
        }
      }
      addToast('Bulk delete failed', 'error')
    },
    onSuccess: (result) => {
      addToast(
        `Deleted ${result.deleted} job${result.deleted !== 1 ? 's' : ''}`,
        'success',
      )
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
  })
}

export function useBulkTransitionJobs() {
  const { ready } = useSession()
  const { addToast } = useToast()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (vars: { jobIds: string[]; toStatus: string }) => {
      if (!ready) throw new Error('Session not ready')
      return bulkTransitionJobs(vars.jobIds, vars.toStatus)
    },
    onSuccess: (result) => {
      const parts = [
        result.transitioned > 0
          ? `${result.transitioned} transitioned`
          : null,
        result.skipped > 0 ? `${result.skipped} skipped` : null,
        result.not_found > 0 ? `${result.not_found} not found` : null,
      ].filter(Boolean)
      addToast(parts.join(', ') || 'No changes made', 'info')
      void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
    onError: () => {
      addToast('Bulk transition failed', 'error')
    },
  })
}

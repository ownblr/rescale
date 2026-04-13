import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { z } from 'zod'

import type {
  ApiError,
  Job,
  JobAuditEntry,
  JobDetail,
  JobStatusEntry,
  PaginatedResponse,
  SessionResponse,
} from '../types/api'
import { randomId } from './randomId'
import { refreshSessionAfterForbidden } from './sessionRefresh'
import {
  auditEntrySchema,
  jobDetailSchema,
  jobSchema,
  jobStatusEntrySchema,
  paginatedJobsSchema,
  parseWithSchema,
  sessionSchema,
} from './schemas'

export const apiClient = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

let sessionRefreshPromise: Promise<void> | null = null

async function ensureSessionRefreshed(): Promise<void> {
  if (!sessionRefreshPromise) {
    sessionRefreshPromise = refreshSessionAfterForbidden().finally(() => {
      sessionRefreshPromise = null
    })
  }
  return sessionRefreshPromise
}

apiClient.interceptors.request.use((config) => {
  const csrf = getCsrfToken()
  if (csrf) {
    config.headers['X-CSRFToken'] = csrf
  }
  return config
})

apiClient.interceptors.response.use(
  (r) => r,
  async (error: AxiosError) => {
    const err = error as AxiosError
    const status = err.response?.status
    const originalRequest = err.config as InternalAxiosRequestConfig | undefined

    if (status === 403 && originalRequest && !originalRequest._sessionRetried) {
      const url = originalRequest.url ?? ''
      if (url.includes('/session/')) {
        const data = err.response?.data as ApiError | undefined
        err.apiError = data?.error ?? undefined
        return Promise.reject(err)
      }
      originalRequest._sessionRetried = true
      try {
        await ensureSessionRefreshed()
        const csrf = getCsrfToken()
        if (csrf) {
          originalRequest.headers['X-CSRFToken'] = csrf
        }
        return apiClient.request(originalRequest)
      } catch {
        const data = err.response?.data as ApiError | undefined
        err.apiError = data?.error ?? undefined
        return Promise.reject(err)
      }
    }

    const data = err.response?.data as ApiError | undefined
    err.apiError = data?.error ?? undefined
    return Promise.reject(err)
  },
)

export function getCsrfToken(): string | null {
  const match = document.cookie.match(/csrftoken=([^;]+)/)
  return match ? decodeURIComponent(match[1] ?? '') : null
}

export function generateIdempotencyKey(clientId: string, action: string): string {
  return `${clientId}:${action}:${randomId()}`
}

export async function initSession(): Promise<SessionResponse> {
  const { data } = await apiClient.get<unknown>('/session/')
  return parseWithSchema(sessionSchema, data, 'initSession')
}

export async function listJobs(params: {
  cursor?: string
  page_size?: number
  lifecycle_status?: string
  condition?: string
  sort?: string
}): Promise<PaginatedResponse<Job>> {
  const { data } = await apiClient.get<unknown>('/jobs/', { params })
  return parseWithSchema(paginatedJobsSchema, data, 'listJobs')
}

export async function createJob(data: {
  name: string
  idempotency_key: string
}): Promise<Job> {
  const { data: body } = await apiClient.post<unknown>('/jobs/', data)
  return parseWithSchema(jobSchema, body, 'createJob')
}

export async function getJob(id: string): Promise<JobDetail> {
  const { data } = await apiClient.get<unknown>(`/jobs/${id}/`)
  return parseWithSchema(jobDetailSchema, data, 'getJob')
}

export async function transitionJob(
  id: string,
  data: {
    to_status: string
    version: number
    notes?: string
    idempotency_key: string
  },
): Promise<Job> {
  const { data: body } = await apiClient.patch<unknown>(`/jobs/${id}/`, data)
  return parseWithSchema(jobSchema, body, 'transitionJob')
}

export async function addCondition(
  id: string,
  data: { condition: string; notes?: string },
): Promise<Job> {
  const { data: body } = await apiClient.post<unknown>(`/jobs/${id}/conditions/`, data)
  return parseWithSchema(jobSchema, body, 'addCondition')
}

export async function removeCondition(
  id: string,
  data: { condition: string },
): Promise<Job> {
  const { data: body } = await apiClient.post<unknown>(
    `/jobs/${id}/conditions/remove/`,
    data,
  )
  return parseWithSchema(jobSchema, body, 'removeCondition')
}

export async function deleteJob(id: string): Promise<void> {
  await apiClient.delete(`/jobs/${id}/`)
}

export async function bulkDeleteJobs(
  jobIds: string[],
): Promise<{ deleted: number; not_found: number }> {
  const { data } = await apiClient.post<unknown>('/jobs/bulk/delete/', {
    job_ids: jobIds,
  })
  return data as { deleted: number; not_found: number }
}

export async function bulkTransitionJobs(
  jobIds: string[],
  toStatus: string,
): Promise<{
  transitioned: number
  skipped: number
  not_found: number
}> {
  const { data } = await apiClient.post<unknown>('/jobs/bulk/transition/', {
    job_ids: jobIds,
    to_status: toStatus,
  })
  return data as {
    transitioned: number
    skipped: number
    not_found: number
  }
}

export async function getJobHistory(id: string): Promise<{ data: JobStatusEntry[] }> {
  const { data } = await apiClient.get<unknown>(`/jobs/${id}/history/`)
  const parsed = parseWithSchema(
    z.object({ data: z.array(jobStatusEntrySchema) }),
    data,
    'getJobHistory',
  )
  return parsed
}

export async function getJobAudit(id: string): Promise<{ data: JobAuditEntry[] }> {
  const { data } = await apiClient.get<unknown>(`/jobs/${id}/audit/`)
  const parsed = parseWithSchema(
    z.object({ data: z.array(auditEntrySchema) }),
    data,
    'getJobAudit',
  )
  return parsed
}

import { z } from 'zod'

import type {
  JobAuditEntry,
  JobDetail,
  JobStatusEntry,
  Job as JobType,
  PaginatedResponse,
  SessionResponse,
} from '../types/api'

const jobLifecycleStatusSchema = z.enum([
  'PENDING',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
])

const jobConditionSchema = z.enum(['WARNING', 'PAUSED', 'RESOURCE_CONSTRAINED'])

const auditEventTypeSchema = z.enum([
  'JOB_CREATED',
  'JOB_DELETED',
  'LIFECYCLE_TRANSITIONED',
  'CONDITION_ADDED',
  'CONDITION_REMOVED',
  'JOB_UPDATED',
])

export const jobStatusEntrySchema: z.ZodType<JobStatusEntry> = z.object({
  id: z.string().uuid(),
  job_id: z.string().uuid(),
  category: z.enum(['LIFECYCLE', 'CONDITION']),
  status_type: z.string(),
  is_active: z.boolean(),
  timestamp: z.string(),
  notes: z.string(),
})

export const auditEntrySchema: z.ZodType<JobAuditEntry> = z.object({
  id: z.string().uuid(),
  job_id: z.string().uuid(),
  event_type: auditEventTypeSchema,
  before_state: z.record(z.string(), z.unknown()).nullable(),
  after_state: z.record(z.string(), z.unknown()).nullable(),
  session_key: z.string(),
  request_id: z.string(),
  timestamp: z.string(),
})

const jobFields = {
  id: z.string().uuid(),
  name: z.string(),
  lifecycle_status: jobLifecycleStatusSchema,
  version: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  active_conditions: z.array(jobConditionSchema),
  active_condition_details: z.array(jobStatusEntrySchema),
}

export const jobSchema: z.ZodType<JobType> = z.object(jobFields)

export const jobDetailSchema: z.ZodType<JobDetail> = z.object({
  ...jobFields,
  status_history: z.array(jobStatusEntrySchema),
  audit_log: z.array(auditEntrySchema),
})

const paginationSchema = z.object({
  next_cursor: z.string().nullable(),
  has_next: z.boolean(),
  page_size: z.number().int(),
  total_count: z.number().int(),
})

export const paginatedJobsSchema: z.ZodType<PaginatedResponse<JobType>> = z.object({
  data: z.array(jobSchema),
  pagination: paginationSchema,
})

export const sessionSchema: z.ZodType<SessionResponse> = z.object({
  client_id: z.string(),
  created: z.boolean(),
})

function formatZodError(err: z.ZodError, label: string): Error {
  const first = err.issues[0]
  const path = first?.path.length ? first.path.join('.') : '(root)'
  const msg = first?.message ?? 'validation failed'
  return new Error(`${label}: field "${path}" — ${msg}`)
}

export function parseWithSchema<T>(
  schema: z.ZodType<T>,
  data: unknown,
  label: string,
): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw formatZodError(result.error, label)
  }
  return result.data
}

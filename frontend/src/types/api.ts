export type JobLifecycleStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'

export type JobCondition = 'WARNING' | 'PAUSED' | 'RESOURCE_CONSTRAINED'

export type AuditEventType =
  | 'JOB_CREATED'
  | 'JOB_DELETED'
  | 'LIFECYCLE_TRANSITIONED'
  | 'CONDITION_ADDED'
  | 'CONDITION_REMOVED'
  | 'JOB_UPDATED'

export interface JobStatusEntry {
  id: string
  job_id: string
  category: 'LIFECYCLE' | 'CONDITION'
  status_type: string
  is_active: boolean
  timestamp: string
  notes: string
}

export interface JobAuditEntry {
  id: string
  job_id: string
  event_type: AuditEventType
  before_state: Record<string, unknown> | null
  after_state: Record<string, unknown> | null
  session_key: string
  request_id: string
  timestamp: string
}

export interface Job {
  id: string
  name: string
  lifecycle_status: JobLifecycleStatus
  version: number
  created_at: string
  updated_at: string
  active_conditions: JobCondition[]
  active_condition_details: JobStatusEntry[]
}

export interface JobDetail extends Job {
  status_history: JobStatusEntry[]
  audit_log: JobAuditEntry[]
}

export interface Pagination {
  next_cursor: string | null
  has_next: boolean
  page_size: number
  total_count: number
}

export interface PaginatedResponse<T> {
  data: T[]
  pagination: Pagination
}

export interface SessionResponse {
  client_id: string
  created: boolean
}

export interface ApiError {
  error: {
    code: string
    message: string
    details?: Record<string, unknown>
  }
}

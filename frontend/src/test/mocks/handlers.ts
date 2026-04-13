import type { Job, JobDetail } from '../../types/api'

export function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Test Job',
    lifecycle_status: 'PENDING',
    version: 1,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    active_conditions: [],
    active_condition_details: [],
    ...overrides,
  }
}

export function makeJobDetail(overrides: Partial<JobDetail> = {}): JobDetail {
  return {
    ...makeJob(),
    status_history: [],
    audit_log: [],
    ...overrides,
  }
}

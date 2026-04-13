import { render, screen } from '@testing-library/react'

import { AddConditionButton } from '../../components/AddConditionButton'
import type { Job } from '../../types/api'

vi.mock('../../hooks/useJobMutations', () => ({
  useAddCondition: () => ({ mutate: vi.fn(), isPending: false }),
}))

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job-1',
    name: 'Test job',
    lifecycle_status: 'RUNNING',
    version: 2,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    active_conditions: [],
    active_condition_details: [],
    ...overrides,
  }
}

describe('AddConditionButton', () => {
  it('enables the control when lifecycle is non-terminal', () => {
    render(<AddConditionButton job={makeJob()} />)
    expect(screen.getByTestId('add-condition-btn-job-1')).not.toBeDisabled()
  })

  it('disables the control when lifecycle is COMPLETED', () => {
    render(<AddConditionButton job={makeJob({ lifecycle_status: 'COMPLETED' })} />)
    expect(screen.getByTestId('add-condition-btn-job-1')).toBeDisabled()
  })
})

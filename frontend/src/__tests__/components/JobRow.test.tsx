import { fireEvent, render, screen } from '@testing-library/react'

import { JobRow } from '../../components/JobRow'
import { makeJob } from '../../test/mocks/handlers'

vi.mock('../../hooks/useJobMutations', () => ({
  useDeleteJob: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useRemoveCondition: () => ({
    mutate: vi.fn(),
  }),
  isJobPending: () => false,
}))

describe('JobRow', () => {
  const job = makeJob({ id: 'job-abc', name: 'My Job' })

  it('renders job row with correct testid', () => {
    render(
      <JobRow
        job={job}
        isDetailSelected={false}
        isBulkSelected={false}
        onToggleBulkSelect={() => {}}
        onSelect={() => {}}
        onJobDeleted={() => {}}
      />,
    )
    expect(screen.getByTestId('job-row-job-abc')).toBeInTheDocument()
  })

  it('renders job name', () => {
    render(
      <JobRow
        job={job}
        isDetailSelected={false}
        isBulkSelected={false}
        onToggleBulkSelect={() => {}}
        onSelect={() => {}}
        onJobDeleted={() => {}}
      />,
    )
    expect(screen.getByTestId('job-name-job-abc')).toHaveTextContent('My Job')
  })

  it('calls onSelect when row is clicked', () => {
    const onSelect = vi.fn()
    render(
      <JobRow
        job={job}
        isDetailSelected={false}
        isBulkSelected={false}
        onToggleBulkSelect={() => {}}
        onSelect={onSelect}
        onJobDeleted={() => {}}
      />,
    )
    fireEvent.click(screen.getByTestId('job-row-job-abc'))
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('shows delete button', () => {
    render(
      <JobRow
        job={job}
        isDetailSelected={false}
        isBulkSelected={false}
        onToggleBulkSelect={() => {}}
        onSelect={() => {}}
        onJobDeleted={() => {}}
      />,
    )
    expect(screen.getByTestId('delete-job-btn-job-abc')).toBeInTheDocument()
  })

  it('shows inline confirm when delete clicked', () => {
    render(
      <JobRow
        job={job}
        isDetailSelected={false}
        isBulkSelected={false}
        onToggleBulkSelect={() => {}}
        onSelect={() => {}}
        onJobDeleted={() => {}}
      />,
    )
    fireEvent.click(screen.getByTestId('delete-job-btn-job-abc'))
    expect(screen.getByText(/sure/i)).toBeInTheDocument()
  })

  it('renders status badge', () => {
    render(
      <JobRow
        job={job}
        isDetailSelected={false}
        isBulkSelected={false}
        onToggleBulkSelect={() => {}}
        onSelect={() => {}}
        onJobDeleted={() => {}}
      />,
    )
    expect(screen.getByTestId('job-lifecycle-status-job-abc')).toBeInTheDocument()
  })

  it('renders condition chips for active conditions', () => {
    const jobWithConditions = makeJob({
      id: 'job-cond',
      active_conditions: ['WARNING', 'PAUSED'],
    })
    render(
      <JobRow
        job={jobWithConditions}
        isDetailSelected={false}
        isBulkSelected={false}
        onToggleBulkSelect={() => {}}
        onSelect={() => {}}
        onJobDeleted={() => {}}
      />,
    )
    expect(screen.getByTestId('job-condition-job-cond-WARNING')).toBeInTheDocument()
    expect(screen.getByTestId('job-condition-job-cond-PAUSED')).toBeInTheDocument()
  })
})

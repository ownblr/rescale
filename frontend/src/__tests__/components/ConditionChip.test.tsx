import { fireEvent, render, screen } from '@testing-library/react'

import { ConditionChip } from '../../components/ConditionChip'

describe('ConditionChip', () => {
  it('renders WARNING condition', () => {
    render(<ConditionChip condition="WARNING" jobId="job-1" />)
    expect(screen.getByTestId('job-condition-job-1-WARNING')).toBeInTheDocument()
  })

  it('renders PAUSED condition', () => {
    render(<ConditionChip condition="PAUSED" jobId="job-1" />)
    expect(screen.getByTestId('job-condition-job-1-PAUSED')).toBeInTheDocument()
  })

  it('renders RESOURCE_CONSTRAINED condition', () => {
    render(<ConditionChip condition="RESOURCE_CONSTRAINED" jobId="job-1" />)
    expect(screen.getByTestId('job-condition-job-1-RESOURCE_CONSTRAINED')).toBeInTheDocument()
  })

  it('does not render remove button when onRemove not provided', () => {
    render(<ConditionChip condition="WARNING" jobId="job-1" />)
    expect(screen.queryByTestId('remove-condition-btn-job-1-WARNING')).not.toBeInTheDocument()
  })

  it('renders remove button when onRemove is provided', () => {
    const onRemove = vi.fn()
    render(<ConditionChip condition="WARNING" jobId="job-1" onRemove={onRemove} />)
    expect(screen.getByTestId('remove-condition-btn-job-1-WARNING')).toBeInTheDocument()
  })

  it('calls onRemove when remove button clicked', () => {
    const onRemove = vi.fn()
    render(<ConditionChip condition="WARNING" jobId="job-1" onRemove={onRemove} />)
    fireEvent.click(screen.getByTestId('remove-condition-btn-job-1-WARNING'))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})

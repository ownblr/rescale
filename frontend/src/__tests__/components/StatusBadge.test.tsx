import { render, screen } from '@testing-library/react'

import { StatusBadge } from '../../components/StatusBadge'

describe('StatusBadge', () => {
  it('renders PENDING status', () => {
    render(<StatusBadge status="PENDING" id="job-1" />)
    expect(screen.getByTestId('job-lifecycle-status-job-1')).toHaveTextContent('PENDING')
  })

  it('renders RUNNING status with correct testid', () => {
    render(<StatusBadge status="RUNNING" id="job-2" />)
    expect(screen.getByTestId('job-lifecycle-status-job-2')).toBeInTheDocument()
  })

  it('renders COMPLETED status', () => {
    render(<StatusBadge status="COMPLETED" id="job-3" />)
    expect(screen.getByTestId('job-lifecycle-status-job-3')).toHaveTextContent('COMPLETED')
  })

  it('renders FAILED status', () => {
    render(<StatusBadge status="FAILED" id="job-4" />)
    expect(screen.getByTestId('job-lifecycle-status-job-4')).toHaveTextContent('FAILED')
  })

  it('renders CANCELLED status', () => {
    render(<StatusBadge status="CANCELLED" id="job-5" />)
    expect(screen.getByTestId('job-lifecycle-status-job-5')).toHaveTextContent('CANCELLED')
  })
})

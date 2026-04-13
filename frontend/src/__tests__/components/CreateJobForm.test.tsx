import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import type { Job } from '../../types/api'
import { CreateJobForm } from '../../components/CreateJobForm'

const mockMutate = vi.fn(
  (vars: { name: string }, options?: { onSuccess?: (job: Job) => void }) => {
    options?.onSuccess?.({
      id: '00000000-0000-0000-0000-000000000099',
      name: vars.name,
      lifecycle_status: 'PENDING',
      version: 1,
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
      active_conditions: [],
      active_condition_details: [],
    })
  },
)

vi.mock('../../hooks/useJobMutations', () => ({
  useCreateJob: () => ({
    mutate: mockMutate,
    isPending: false,
  }),
}))

vi.mock('../../lib/SessionContext', () => ({
  useSession: () => ({
    ready: true,
    clientId: 'test-client-id',
  }),
}))

vi.mock('../../components/Toast', () => ({
  useToast: () => ({ addToast: vi.fn() }),
}))

describe('CreateJobForm', () => {
  beforeEach(() => {
    mockMutate.mockClear()
  })

  it('renders input and submit button', () => {
    render(<CreateJobForm />)
    expect(screen.getByTestId('job-name-input')).toBeInTheDocument()
    expect(screen.getByTestId('create-job-btn')).toBeInTheDocument()
  })

  it('shows validation error when submitted with empty name', async () => {
    render(<CreateJobForm />)
    fireEvent.click(screen.getByTestId('create-job-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('name-validation-error')).toBeInTheDocument()
    })
  })

  it('shows validation error when name is only whitespace', async () => {
    render(<CreateJobForm />)
    fireEvent.change(screen.getByTestId('job-name-input'), {
      target: { value: '   ' },
    })
    fireEvent.click(screen.getByTestId('create-job-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('name-validation-error')).toBeInTheDocument()
    })
  })

  it('clears input after successful submission', async () => {
    render(<CreateJobForm />)
    const input = screen.getByTestId('job-name-input')
    fireEvent.change(input, {
      target: { value: 'My Test Job' },
    })
    fireEvent.click(screen.getByTestId('create-job-btn'))
    await waitFor(() => {
      expect(input).toHaveValue('')
    })
  })

  it('does not show validation error for valid name', async () => {
    render(<CreateJobForm />)
    fireEvent.change(screen.getByTestId('job-name-input'), {
      target: { value: 'Valid Job Name' },
    })
    fireEvent.click(screen.getByTestId('create-job-btn'))
    await waitFor(() => {
      expect(screen.queryByTestId('name-validation-error')).not.toBeInTheDocument()
    })
  })

  it('submits on Enter key press', async () => {
    render(<CreateJobForm />)
    const input = screen.getByTestId('job-name-input')
    fireEvent.change(input, { target: { value: 'Enter Key Job' } })
    const form = input.closest('form')
    expect(form).not.toBeNull()
    fireEvent.submit(form!)
    await waitFor(() => {
      expect(mockMutate).toHaveBeenCalledWith(
        { name: 'Enter Key Job' },
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      )
    })
  })
})

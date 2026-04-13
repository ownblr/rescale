import { fireEvent, render, screen } from '@testing-library/react'

import type { JobListFilters } from '../../hooks/useJobs'
import { EMPTY_CONDITION_FILTER, FilterBar } from '../../components/FilterBar'

describe('FilterBar', () => {
  const defaultFilters: JobListFilters = { sort: 'created_at_desc' }

  it('renders all three filter controls', () => {
    render(<FilterBar filters={defaultFilters} onChange={() => {}} />)
    expect(screen.getByTestId('status-filter')).toBeInTheDocument()
    expect(screen.getByTestId('condition-filter')).toBeInTheDocument()
    expect(screen.getByTestId('sort-control')).toBeInTheDocument()
  })

  it('calls onChange when status filter changes', () => {
    const onChange = vi.fn()
    render(<FilterBar filters={defaultFilters} onChange={onChange} />)
    fireEvent.change(screen.getByTestId('status-filter'), {
      target: { value: 'RUNNING' },
    })
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ lifecycle_status: 'RUNNING' }),
    )
  })

  it('opens condition panel and toggles a condition', () => {
    const onChange = vi.fn()
    render(<FilterBar filters={defaultFilters} onChange={onChange} />)
    fireEvent.click(screen.getByTestId('condition-filter'))
    expect(screen.getByTestId('condition-filter-panel')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('condition-filter-option-WARNING'))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ condition: 'none,PAUSED,RESOURCE_CONSTRAINED' }),
    )
  })

  it('select all clears condition filter (all options)', () => {
    const onChange = vi.fn()
    render(
      <FilterBar
        filters={{ ...defaultFilters, condition: 'WARNING' }}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByTestId('condition-filter'))
    fireEvent.click(screen.getByTestId('condition-filter-select-all'))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ condition: undefined }),
    )
  })

  it('unchecking select all sets empty condition filter', () => {
    const onChange = vi.fn()
    render(<FilterBar filters={defaultFilters} onChange={onChange} />)
    fireEvent.click(screen.getByTestId('condition-filter'))
    fireEvent.click(screen.getByTestId('condition-filter-select-all'))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ condition: EMPTY_CONDITION_FILTER }),
    )
  })

  it('allows unchecking the last condition option', () => {
    const onChange = vi.fn()
    render(
      <FilterBar
        filters={{ ...defaultFilters, condition: 'none' }}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByTestId('condition-filter'))
    fireEvent.click(screen.getByTestId('condition-filter-option-none'))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ condition: EMPTY_CONDITION_FILTER }),
    )
  })

  it('reflects partial condition in checkboxes', () => {
    render(
      <FilterBar
        filters={{ ...defaultFilters, condition: 'none' }}
        onChange={() => {}}
      />,
    )
    fireEvent.click(screen.getByTestId('condition-filter'))
    expect(screen.getByTestId('condition-filter-option-none')).toBeChecked()
    expect(screen.getByTestId('condition-filter-option-WARNING')).not.toBeChecked()
  })

  it('calls onChange when sort control changes', () => {
    const onChange = vi.fn()
    render(<FilterBar filters={defaultFilters} onChange={onChange} />)
    fireEvent.change(screen.getByTestId('sort-control'), {
      target: { value: 'name_asc' },
    })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ sort: 'name_asc' }))
  })

  it('clears lifecycle_status when empty option selected', () => {
    const onChange = vi.fn()
    render(
      <FilterBar
        filters={{ ...defaultFilters, lifecycle_status: 'RUNNING' }}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByTestId('status-filter'), {
      target: { value: '' },
    })
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ lifecycle_status: undefined }),
    )
  })
})

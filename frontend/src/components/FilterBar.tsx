import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'

import type { JobListFilters } from '../hooks/useJobs'

const CONDITION_TYPES = ['WARNING', 'PAUSED', 'RESOURCE_CONSTRAINED'] as const
const NONE_KEY = 'none'

type ConditionFilterKey = typeof NONE_KEY | (typeof CONDITION_TYPES)[number]

const ORDER_KEYS: readonly ConditionFilterKey[] = [
  NONE_KEY,
  ...CONDITION_TYPES,
]

/** API: match no jobs (UI: zero condition checkboxes selected). */
export const EMPTY_CONDITION_FILTER = '__empty__'

/** Underscores → spaces; first letter of each word capitalized, rest lowercase. */
function titleCaseWords(value: string): string {
  return value
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
}

function conditionTypeLabel(key: ConditionFilterKey): string {
  if (key === NONE_KEY) return titleCaseWords('NO_CONDITIONS')
  return titleCaseWords(key)
}

function parseConditionKeys(condition: string | undefined): Set<ConditionFilterKey> {
  if (condition === EMPTY_CONDITION_FILTER) {
    return new Set()
  }
  if (condition == null || condition === '') {
    return new Set(ORDER_KEYS)
  }
  const set = new Set<ConditionFilterKey>()
  for (const p of condition.split(',')) {
    const t = p.trim()
    if (!t) continue
    if (t.toLowerCase() === NONE_KEY) {
      set.add(NONE_KEY)
    } else if ((CONDITION_TYPES as readonly string[]).includes(t)) {
      set.add(t as (typeof CONDITION_TYPES)[number])
    }
  }
  if (set.size === 0) return new Set(ORDER_KEYS)
  return set
}

function serializeConditionKeys(keys: Set<ConditionFilterKey>): string | undefined {
  if (keys.size === ORDER_KEYS.length) return undefined
  if (keys.size === 0) return EMPTY_CONDITION_FILTER
  return ORDER_KEYS.filter((k) => keys.has(k)).join(',')
}

function labelForCondition(condition: string | undefined): string {
  if (condition === EMPTY_CONDITION_FILTER) return titleCaseWords('NONE_SELECTED')
  if (condition == null || condition === '') return 'Conditions'
  const keys = parseConditionKeys(condition)
  if (keys.size === ORDER_KEYS.length) return 'Conditions'
  const parts = ORDER_KEYS.filter((k) => keys.has(k)).map((k) => conditionTypeLabel(k))
  const s = parts.join(', ')
  return s.length > 26 ? `${s.slice(0, 25)}…` : s
}

interface FilterBarProps {
  filters: JobListFilters
  onChange: (next: JobListFilters) => void
}

function ConditionFilterDropdown({ filters, onChange }: FilterBarProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const selectAllRef = useRef<HTMLInputElement>(null)

  const keys = useMemo(
    () => parseConditionKeys(filters.condition),
    [filters.condition],
  )

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const allSelected = keys.size === ORDER_KEYS.length

  useLayoutEffect(() => {
    const el = selectAllRef.current
    if (el) el.indeterminate = !allSelected && keys.size > 0
  }, [allSelected, keys])

  function setConditionKeys(next: Set<ConditionFilterKey>): void {
    onChange({ ...filters, condition: serializeConditionKeys(next) })
  }

  function toggleKey(key: ConditionFilterKey): void {
    const next = new Set(keys)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    setConditionKeys(next)
  }

  function onSelectAllChange(e: ChangeEvent<HTMLInputElement>): void {
    if (e.target.checked) {
      onChange({ ...filters, condition: undefined })
    } else {
      onChange({ ...filters, condition: EMPTY_CONDITION_FILTER })
    }
  }

  return (
    <div className="relative min-w-0 flex-1" ref={wrapRef}>
      <button
        type="button"
        data-testid="condition-filter"
        className="flex h-8 w-full min-w-0 items-center justify-between gap-1 rounded border px-2 text-left text-xs outline-none"
        style={{
          borderColor: 'var(--control-border)',
          background: 'var(--control-bg)',
          color: 'var(--text-primary)',
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="min-w-0 truncate">{labelForCondition(filters.condition)}</span>
        <span className="shrink-0 text-[10px] opacity-70" aria-hidden>
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open ? (
        <div
          data-testid="condition-filter-panel"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[min(70vh,320px)] overflow-auto rounded border p-2 shadow-lg"
          style={{
            borderColor: 'var(--control-border)',
            background: 'var(--panel-bg, var(--control-bg))',
            color: 'var(--text-primary)',
          }}
          role="listbox"
          aria-multiselectable
          onMouseDown={(e) => e.stopPropagation()}
        >
          <label className="flex cursor-pointer items-center gap-2 border-b pb-2 text-xs font-medium">
            <input
              ref={selectAllRef}
              type="checkbox"
              data-testid="condition-filter-select-all"
              className="rounded border"
              checked={allSelected}
              onChange={onSelectAllChange}
            />
            {titleCaseWords('SELECT_ALL')}
          </label>
          <div className="mt-2 flex flex-col gap-1.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                data-testid="condition-filter-option-none"
                className="rounded border"
                checked={keys.has(NONE_KEY)}
                onChange={() => toggleKey(NONE_KEY)}
              />
              {conditionTypeLabel(NONE_KEY)}
            </label>
            {CONDITION_TYPES.map((c) => (
              <label key={c} className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  data-testid={`condition-filter-option-${c}`}
                  className="rounded border"
                  checked={keys.has(c)}
                  onChange={() => toggleKey(c)}
                />
                {conditionTypeLabel(c)}
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function FilterBar({ filters, onChange }: FilterBarProps): JSX.Element {
  return (
    <div className="flex w-full items-center gap-2">
      <select
        data-testid="status-filter"
        className="h-8 flex-1 rounded border px-2 text-xs outline-none"
        style={{
          borderColor: 'var(--control-border)',
          background: 'var(--control-bg)',
          color: 'var(--text-primary)',
        }}
        value={filters.lifecycle_status ?? ''}
        onChange={(e) =>
          onChange({
            ...filters,
            lifecycle_status: e.target.value || undefined,
          })
        }
      >
        <option value="">{titleCaseWords('ALL_STATUSES')}</option>
        <option value="PENDING">{titleCaseWords('PENDING')}</option>
        <option value="RUNNING">{titleCaseWords('RUNNING')}</option>
        <option value="COMPLETED">{titleCaseWords('COMPLETED')}</option>
        <option value="FAILED">{titleCaseWords('FAILED')}</option>
        <option value="CANCELLED">{titleCaseWords('CANCELLED')}</option>
      </select>
      <ConditionFilterDropdown filters={filters} onChange={onChange} />
      <select
        data-testid="sort-control"
        className="h-8 flex-[1.2] rounded border px-2 text-xs outline-none"
        style={{
          borderColor: 'var(--control-border)',
          background: 'var(--control-bg)',
          color: 'var(--text-primary)',
        }}
        value={filters.sort ?? 'created_at_desc'}
        onChange={(e) =>
          onChange({
            ...filters,
            sort: e.target.value,
          })
        }
      >
        <option value="created_at_desc">Newest</option>
        <option value="created_at_asc">Oldest</option>
        <option value="name_asc">Name A–Z</option>
        <option value="name_desc">Name Z–A</option>
      </select>
    </div>
  )
}

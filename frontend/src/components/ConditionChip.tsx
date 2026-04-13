import type { JobCondition } from '../types/api'

const CONDITION_STYLES: Record<JobCondition, { bg: string; color: string }> = {
  WARNING: { bg: 'rgba(120,53,15,0.2)', color: '#fcd34d' },
  PAUSED: { bg: 'rgba(76,29,149,0.2)', color: '#c4b5fd' },
  RESOURCE_CONSTRAINED: { bg: 'rgba(124,45,18,0.2)', color: '#fdba74' },
}

interface ConditionChipProps {
  condition: JobCondition
  jobId: string
  onRemove?: () => void
}

export function ConditionChip({ condition, jobId, onRemove }: ConditionChipProps): JSX.Element {
  const cfg = CONDITION_STYLES[condition]
  return (
    <span
      data-testid={`job-condition-${jobId}-${condition}`}
      role="note"
      aria-label={`Condition: ${condition}`}
      className="inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{ background: cfg.bg, color: cfg.color }}
    >
      <span className="truncate">{condition}</span>
      {onRemove ? (
        <button
          type="button"
          data-testid={`remove-condition-btn-${jobId}-${condition}`}
          className="rounded px-0.5 text-xs leading-none"
          style={{ color: cfg.color }}
          aria-label={`Remove ${condition}`}
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          ×
        </button>
      ) : null}
    </span>
  )
}

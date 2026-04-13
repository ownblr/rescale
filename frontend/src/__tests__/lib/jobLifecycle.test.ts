import { canAddConditionsToJob } from '../../lib/jobLifecycle'

describe('canAddConditionsToJob', () => {
  it('returns true for PENDING and RUNNING', () => {
    expect(canAddConditionsToJob('PENDING')).toBe(true)
    expect(canAddConditionsToJob('RUNNING')).toBe(true)
  })

  it('returns false for terminal lifecycle phases', () => {
    expect(canAddConditionsToJob('COMPLETED')).toBe(false)
    expect(canAddConditionsToJob('FAILED')).toBe(false)
    expect(canAddConditionsToJob('CANCELLED')).toBe(false)
  })
})

import { expect, test } from '@playwright/test'

import {
  createJob,
  getJobIdByName,
  openJobDetailPanel,
  resetDb,
  transitionJob,
} from './helpers'

test.describe('Audit Log', () => {
  let jobName: string
  let jobId: string

  test.beforeEach(async ({ page }) => {
    await resetDb(page)
    jobName = `Audit Test Job ${Date.now()}`
    await createJob(page, jobName)
    jobId = await getJobIdByName(page, jobName)
  })

  test('audit log - shows JOB_CREATED event after creation', async ({
    page,
  }) => {
    await openJobDetailPanel(page, jobId)
    await page.getByTestId(`view-audit-btn-${jobId}`).click()
    await expect(page.getByTestId('audit-panel')).toBeVisible()
    await expect(
      page.getByTestId(/^audit-entry-/).filter({ hasText: 'JOB_CREATED' }),
    ).toBeVisible()
  })

  test('audit log - shows LIFECYCLE_TRANSITIONED with before and after state', async ({
    page,
  }) => {
    await transitionJob(page, jobId, 'RUNNING')
    await openJobDetailPanel(page, jobId)
    await page.getByTestId(`view-audit-btn-${jobId}`).click()
    const entry = page
      .getByTestId(/^audit-entry-/)
      .filter({ hasText: 'LIFECYCLE_TRANSITIONED' })
    await expect(entry).toBeVisible()
    await expect(entry).toContainText('PENDING')
    await expect(entry).toContainText('RUNNING')
  })

  test('audit log - shows CONDITION_ADDED event', async ({ page }) => {
    await page.getByTestId(`add-condition-btn-${jobId}`).click()
    await page.getByRole('button', { name: 'WARNING' }).click()
    await openJobDetailPanel(page, jobId)
    await page.getByTestId(`view-audit-btn-${jobId}`).click()
    await expect(
      page.getByTestId(/^audit-entry-/).filter({ hasText: 'CONDITION_ADDED' }),
    ).toBeVisible()
  })
})

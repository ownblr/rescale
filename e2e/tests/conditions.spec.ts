import { expect, test } from '@playwright/test'

import {
  createJob,
  getJobIdByName,
  resetDb,
} from './helpers'

test.describe('Conditions', () => {
  let jobName: string
  let jobId: string

  test.beforeEach(async ({ page }) => {
    await resetDb(page)
    jobName = `Condition Test Job ${Date.now()}`
    await createJob(page, jobName)
    jobId = await getJobIdByName(page, jobName)
  })

  test('add condition - WARNING chip appears on job row', async ({ page }) => {
    await page.getByTestId(`add-condition-btn-${jobId}`).click()
    await page.getByRole('button', { name: 'WARNING' }).click()
    await expect(
      page.getByTestId(`job-condition-${jobId}-WARNING`),
    ).toBeVisible()
  })

  test('remove condition - WARNING chip disappears', async ({ page }) => {
    await page.getByTestId(`add-condition-btn-${jobId}`).click()
    await page.getByRole('button', { name: 'WARNING' }).click()
    await expect(
      page.getByTestId(`job-condition-${jobId}-WARNING`),
    ).toBeVisible()
    await page.getByTestId(`remove-condition-btn-${jobId}-WARNING`).click()
    await expect(
      page.getByTestId(`job-condition-${jobId}-WARNING`),
    ).not.toBeVisible()
  })

  test('multiple conditions - job shows WARNING and PAUSED simultaneously', async ({
    page,
  }) => {
    await page.getByTestId(`add-condition-btn-${jobId}`).click()
    await page.getByRole('button', { name: 'WARNING' }).click()
    await expect(
      page.getByTestId(`job-condition-${jobId}-WARNING`),
    ).toBeVisible()
    await page.getByTestId(`add-condition-btn-${jobId}`).click()
    await page.getByRole('button', { name: 'PAUSED' }).click()
    await expect(
      page.getByTestId(`job-condition-${jobId}-WARNING`),
    ).toBeVisible()
    await expect(
      page.getByTestId(`job-condition-${jobId}-PAUSED`),
    ).toBeVisible()
  })
})

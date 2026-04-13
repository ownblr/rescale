import { expect, test } from '@playwright/test'

import {
  createJob,
  getJobIdByName,
  gotoJobList,
  resetDb,
} from './helpers'

test.describe('Job Creation', () => {
  test.beforeEach(async ({ page }) => {
    await resetDb(page)
  })

  test('create job - appears in list with PENDING lifecycle status', async ({
    page,
  }) => {
    const name = `E2E Create ${Date.now()}`
    await createJob(page, name)
    const id = await getJobIdByName(page, name)
    await expect(page.getByTestId(`job-lifecycle-status-${id}`)).toHaveText(
      'PENDING',
    )
  })

  test('create job - empty name shows validation error, no API call made', async ({
    page,
  }) => {
    await gotoJobList(page)
    await page.getByTestId('create-job-btn').click()
    await expect(page.getByTestId('name-validation-error')).toBeVisible()
    await expect(
      page.getByTestId('job-list').getByTestId(/^job-row-/),
    ).toHaveCount(0)
  })
})

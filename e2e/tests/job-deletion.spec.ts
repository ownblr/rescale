import { expect, test } from '@playwright/test'

import { createJob, getJobIdByName } from './helpers'

test.describe('Job Deletion', () => {
  test('delete job - job removed from list', async ({ page }) => {
    const name = 'Delete Me'
    await createJob(page, name)
    const id = await getJobIdByName(page, name)
    await page.getByTestId(`delete-job-btn-${id}`).click()
    await page.getByTestId(`delete-job-confirm-yes-${id}`).click()
    await expect(page.getByTestId(`job-row-${id}`)).not.toBeVisible()
  })
})

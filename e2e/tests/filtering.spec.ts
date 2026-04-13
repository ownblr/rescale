import { expect, test } from '@playwright/test'

import { createJob, resetDb } from './helpers'

/**
 * Full filtering/sorting behavior is covered by unit tests and manual QA.
 * This single E2E only proves the controls are mounted and can be interacted with.
 */
test.describe('Filtering and Sorting', () => {
  test('filter and sort controls - present and selectable', async ({ page }) => {
    await resetDb(page)
    await createJob(page, 'Filter controls smoke')
    await expect(page.getByTestId('job-list')).toBeVisible()
    await expect(page.getByTestId('status-filter')).toBeVisible()
    await expect(page.getByTestId('condition-filter')).toBeVisible()
    await expect(page.getByTestId('sort-control')).toBeVisible()
    await page.getByTestId('status-filter').selectOption('PENDING')
    await page.getByTestId('condition-filter').click()
    await expect(page.getByTestId('condition-filter-panel')).toBeVisible()
    await page.getByTestId('condition-filter-option-WARNING').uncheck()
    await page.getByTestId('condition-filter').click()
    await page.getByTestId('sort-control').selectOption('name_asc')
    await expect(page.getByTestId('job-list')).toBeVisible()
  })
})

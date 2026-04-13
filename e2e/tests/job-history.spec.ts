import { expect, test } from '@playwright/test'

import {
  createJob,
  getJobIdByName,
  openJobDetailPanel,
  resetDb,
  transitionJob,
} from './helpers'

test.describe('Job History', () => {
  test('view history - shows all status entries with most recent first', async ({
    page,
  }) => {
    await resetDb(page)
    const name = `History Job ${Date.now()}`
    await createJob(page, name)
    const id = await getJobIdByName(page, name)
    await transitionJob(page, id, 'RUNNING')
    await transitionJob(page, id, 'COMPLETED')
    await openJobDetailPanel(page, id)
    const items = page.getByTestId('history-panel').getByRole('listitem')
    await expect(items).toHaveCount(3)
    await expect(items.nth(0)).toContainText('COMPLETED')
    await expect(items.nth(1)).toContainText('RUNNING')
    await expect(items.nth(2)).toContainText('PENDING')
  })
})

import { expect, test } from '@playwright/test'

import { createJob, getJobIdByName, openJobDetailPanel, resetDb } from './helpers'

test.describe('SSE Stream', () => {
  test('event stream - lifecycle transition appears in live feed without refresh', async ({
    page,
  }) => {
    await resetDb(page)
    const name = `SSE Job ${Date.now()}`
    await createJob(page, name)
    const id = await getJobIdByName(page, name)
    await openJobDetailPanel(page, id)
    await page.getByTestId(`view-stream-btn-${id}`).click()
    const feed = page.getByTestId('event-stream-feed')
    await expect(feed).toBeVisible()

    await page.request.get('/api/session/')
    const cookies = await page.context().cookies()
    const csrf = cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
    const jobRes = await page.request.get(`/api/jobs/${id}/`)
    expect(jobRes.ok()).toBeTruthy()
    const job = (await jobRes.json()) as { version: number }
    const patchRes = await page.request.patch(`/api/jobs/${id}/`, {
      data: {
        to_status: 'RUNNING',
        version: job.version,
        idempotency_key: `e2e-sse-${Date.now()}`,
      },
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': csrf,
      },
    })
    expect(patchRes.ok()).toBeTruthy()

    await expect(feed).toContainText('LIFECYCLE_TRANSITIONED', {
      timeout: 10_000,
    })
  })
})

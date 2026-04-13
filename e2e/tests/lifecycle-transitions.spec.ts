import { expect, test } from '@playwright/test'

import {
  createJob,
  getJobIdByName,
  resetDb,
  transitionJob,
} from './helpers'

test.describe('Lifecycle Transitions', () => {
  let jobName: string
  let jobId: string

  test.beforeEach(async ({ page }) => {
    await resetDb(page)
    jobName = `Transition Test Job ${Date.now()}`
    await createJob(page, jobName)
    jobId = await getJobIdByName(page, jobName)
  })

  test('update lifecycle - PENDING to RUNNING shows updated badge', async ({
    page,
  }) => {
    await transitionJob(page, jobId, 'RUNNING')
    await expect(page.getByTestId(`job-lifecycle-status-${jobId}`)).toHaveText(
      'RUNNING',
    )
  })

  test('update lifecycle - RUNNING to COMPLETED disables further transitions', async ({
    page,
  }) => {
    await transitionJob(page, jobId, 'RUNNING')
    await transitionJob(page, jobId, 'COMPLETED')
    const btn = page.getByTestId(`transition-btn-${jobId}`)
    await expect(btn).toBeDisabled()
  })

  test('update lifecycle - FAILED to PENDING retry is allowed', async ({
    page,
  }) => {
    await transitionJob(page, jobId, 'RUNNING')
    await transitionJob(page, jobId, 'FAILED')
    await expect(page.getByTestId(`job-lifecycle-status-${jobId}`)).toHaveText(
      'FAILED',
    )
    await transitionJob(page, jobId, 'PENDING')
    await expect(page.getByTestId(`job-lifecycle-status-${jobId}`)).toHaveText(
      'PENDING',
    )
  })

  test('update lifecycle - invalid transition shows structured error', async ({
    page,
  }) => {
    await page.request.get('/api/session/')
    const cookies = await page.context().cookies()
    const csrf = cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
    const res = await page.request.patch(
      `/api/jobs/${jobId}/`,
      {
        data: {
          to_status: 'COMPLETED',
          version: 1,
          idempotency_key: 'e2e-invalid-transition',
        },
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrf,
        },
      },
    )
    expect(res.status()).toBe(400)
    const body = (await res.json()) as { error?: { code?: string } }
    expect(body.error?.code).toBe('INVALID_TRANSITION')
  })
})

import { expect, type Locator, type Page } from '@playwright/test'

export async function gotoJobList(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.getByTestId('job-list')).toBeVisible()
}

/** Open the job detail drawer/panel from the list (URL stays `/`). */
export async function openJobDetailPanel(page: Page, jobId: string): Promise<void> {
  await gotoJobList(page)
  await page.getByTestId(`job-row-${jobId}`).click()
  await page.getByTestId(`view-history-btn-${jobId}`).click()
  await expect(page.getByTestId('history-panel')).toBeVisible()
}

const rowVisibleTimeout = 15_000

export async function getJobRowByName(page: Page, name: string): Promise<Locator> {
  const list = page.getByTestId('job-list')
  const row = list.getByTestId(/^job-row-/).filter({ hasText: name })
  await expect(row).toBeVisible({ timeout: rowVisibleTimeout })
  return row
}

export async function getJobIdByName(page: Page, name: string): Promise<string> {
  const row = await getJobRowByName(page, name)
  const tid = await row.getAttribute('data-testid')
  if (!tid?.startsWith('job-row-')) {
    throw new Error('Expected job-row-{id} test id')
  }
  return tid.slice('job-row-'.length)
}

export async function createJob(page: Page, name: string): Promise<Locator> {
  await gotoJobList(page)
  await page.getByTestId('job-name-input').fill(name)
  const postDone = page.waitForResponse(
    (response) =>
      response.url().includes('/api/jobs') &&
      response.request().method() === 'POST' &&
      response.status() === 201,
  )
  await page.getByTestId('create-job-btn').click()
  await postDone
  const row = await getJobRowByName(page, name)
  await expect(row).toBeVisible({ timeout: rowVisibleTimeout })
  return row
}

export async function transitionJob(
  page: Page,
  jobId: string,
  toStatus: string,
): Promise<void> {
  await page.getByTestId(`transition-btn-${jobId}`).click()
  await page.getByTestId(`transition-option-${jobId}-${toStatus}`).click()
  await expect(page.getByTestId(`job-lifecycle-status-${jobId}`)).toHaveText(
    toStatus,
  )
}

export async function resetDb(page: Page): Promise<void> {
  await page.request.get('/api/session/')
  const cookies = await page.context().cookies()
  const csrf = cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
  const res = await page.request.post('/api/test/reset/', {
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': csrf,
    },
  })
  if (!res.ok()) {
    throw new Error(`resetDb failed: ${res.status()} ${await res.text()}`)
  }
}

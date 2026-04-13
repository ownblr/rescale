import { chromium } from '@playwright/test'

async function waitForBackend(baseURL: string, maxRetries = 10): Promise<void> {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(`${baseURL}/health/`)
      if (res.ok) return
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 3000))
  }
  throw new Error('Backend did not become healthy in time')
}

async function resetDatabase(baseURL: string): Promise<void> {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext()
    await context.request.get(`${baseURL}/api/session/`)
    const cookies = await context.cookies()
    const csrf = cookies.find((c) => c.name === 'csrftoken')?.value ?? ''
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ')
    const res = await fetch(`${baseURL}/api/test/reset/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': csrf,
        Cookie: cookieHeader,
      },
    })
    if (!res.ok) {
      throw new Error(`DB reset failed: ${res.status} ${await res.text()}`)
    }
  } finally {
    await browser.close()
  }
}

export default async function globalSetup(): Promise<void> {
  const baseURL = process.env['TEST_BASE_URL'] ?? 'http://localhost:80'
  await waitForBackend(baseURL)
  await resetDatabase(baseURL)
}

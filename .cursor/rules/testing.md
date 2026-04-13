# Cursor Rule: Testing (Playwright E2E)

> Reference: SPEC.md §17

---

## Test-While-Building Rule

**After every code generation step, all existing tests must be run.**
No new feature is considered done until its tests pass.
No existing test may be broken by new code.
If a test breaks, fix it before proceeding.

---

## Framework

**Playwright only.** No Jest, no Vitest, no React Testing Library for E2E flows.
Playwright is the single source of truth for whether the full stack works correctly.

---

## Selector Rules (Non-Negotiable)

**ONLY use:**
- `page.getByRole('button', { name: 'Delete' })`
- `page.getByTestId('job-row-abc123')`

**NEVER use:**
- CSS selectors: `page.locator('.job-row')`, `page.locator('#some-id')`
- XPath: `page.locator('//button')`
- Text content: `page.locator('text=Delete')`
- nth-child or positional selectors

If you need to target an element and `getByRole` doesn't work, add a
`data-testid` to the component. Never work around this rule.

---

## Wait Strategy

**NEVER:**
```typescript
await page.waitForTimeout(2000);  // FORBIDDEN
await page.waitForSelector('.spinner', { state: 'hidden' });  // FORBIDDEN
```

**ALWAYS:**
```typescript
await expect(page.getByTestId('job-row-abc')).toBeVisible();
await expect(page.getByTestId('job-status-abc')).toHaveText('RUNNING');
```

Playwright's `expect()` auto-retries until the assertion passes or the timeout
(default 5s) is reached. Use it everywhere.

---

## Test Independence

Every test must be fully self-contained:
- Create all data it needs via the UI or API calls in `beforeEach`.
- Never rely on data created by a previous test.
- Never rely on test execution order.

Database is reset before the full test suite via the management command
`python manage.py reset_test_db` (called in the `playwright` Docker service
entrypoint before `npx playwright test`).

---

## Playwright Configuration

```typescript
// e2e/playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  workers: 1,          // REQUIRED: single worker prevents shared-state races
  retries: 1,          // retry once on failure before marking as failed
  reporter: 'html',
  use: {
    baseURL: process.env.TEST_BASE_URL || 'http://localhost:80',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  timeout: 30_000,
  expect: {
    timeout: 10_000,   // per-assertion retry timeout
  },
});
```

---

## Test Naming Convention

```typescript
test('<verb> <noun> - <scenario>', async ({ page }) => { ... });
```

Examples:
- `test('create job - appears in list with PENDING status', ...)`
- `test('update job status - PENDING to RUNNING shows new badge', ...)`
- `test('delete job - job removed from list', ...)`

Group related tests in `test.describe`:
```typescript
test.describe('Job Creation', () => { ... });
test.describe('Job Status Update', () => { ... });
test.describe('Job Deletion', () => { ... });
```

---

## Tests to Implement

See SPEC.md §17 for the full list. Minimum required tests:

### Suite: Job Creation
1. `create job - appears in list with PENDING status`
2. `create job - empty name shows validation error`

### Suite: Job Status Update
3. `update job status - PENDING to RUNNING shows new badge`
4. `update job status - RUNNING to COMPLETED disables further transitions`
5. `update job status - FAILED to PENDING (retry) is allowed`

### Suite: Job Deletion
6. `delete job - job removed from list`

### Suite: Job History (stretch)
7. `view job history - shows all status transitions in order`

### Suite: Filtering & Sorting (stretch)
8. Smoke: filter/sort controls visible and selectable (see SPEC §17; full filter logic is not asserted in E2E)

---

## Helper Patterns

Use `test.beforeEach` to navigate to the app and wait for it to be ready:
```typescript
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('job-list')).toBeVisible();
});
```

Create a page object or helper for common actions:
```typescript
// e2e/helpers/createJob.ts
export async function createJob(page: Page, name: string) {
  await page.getByTestId('job-name-input').fill(name);
  await page.getByTestId('create-job-btn').click();
  await expect(page.getByTestId('job-list')).toContainText(name);
}
```

---

## Running Tests

### In Docker (authoritative)

```bash
make test
```

This is the only environment that matters for evaluation. All tests must pass here.

### Locally (development)

```bash
cd e2e
npx playwright test
# or
npx playwright test --headed   # watch the browser
npx playwright test --debug    # Playwright Inspector
```

Requires a running stack (`make up`) at `http://localhost:80`.

### View Report

```bash
npx playwright show-report
```

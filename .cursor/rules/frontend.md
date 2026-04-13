# Cursor Rule: Frontend (React + TypeScript)

> Reference: SPEC.md §2, §3, §7, §11, §12, §13

---

## Test-While-Building Rule

**After every code generation step, all existing tests must be run.**
No new feature is considered done until its tests pass.
No existing test may be broken by new code.
If a test breaks, fix it before proceeding.

---

## TypeScript Strictness

**DO:**
- `strict: true` in `tsconfig.json`. No exceptions.
- Type all function parameters and return values explicitly.
- Derive TypeScript types from Zod schemas:
  ```typescript
  const JobSchema = z.object({ ... });
  type Job = z.infer<typeof JobSchema>;
  ```
- All API types live in `src/types/api.ts` only.

**DON'T:**
- Use `any`. Use `unknown` and narrow it.
- Use `as SomeType` assertions (except for third-party library boundaries).
- Use `// @ts-ignore` or `// @ts-expect-error`.
- Duplicate types across files.

---

## Job State Model

The API no longer has a single `current_status` string. Jobs have:
- `lifecycle_status: string` — one lifecycle phase (PENDING, RUNNING, etc.)
- `active_conditions: string[]` — zero or more concurrent condition flags
- `current_statuses: StatusEntry[]` — authoritative array of all active statuses

Always use `lifecycle_status` for state machine logic (transitions, disabled
states). Use `active_conditions` for rendering condition chips. Never collapse
these back into a single string in the frontend.

```typescript
// src/types/api.ts — canonical schemas
const StatusEntrySchema = z.object({
  status_type: z.string(),
  category: z.enum(["LIFECYCLE", "CONDITION"]),
  since: z.string().datetime(),
  notes: z.string().nullable(),
});

const JobSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  lifecycle_status: z.string(),
  active_conditions: z.array(z.string()),
  current_statuses: z.array(StatusEntrySchema),
  version: z.number().int().positive(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

const AuditEventSchema = z.object({
  id: z.string().uuid(),
  event_type: z.string(),
  actor_session: z.string(),
  request_id: z.string().nullable(),
  before_state: z.record(z.unknown()).nullable(),
  after_state: z.record(z.unknown()).nullable(),
  metadata: z.record(z.unknown()),
  created_at: z.string().datetime(),
});

type Job = z.infer<typeof JobSchema>;
type StatusEntry = z.infer<typeof StatusEntrySchema>;
type AuditEvent = z.infer<typeof AuditEventSchema>;
```

---

## Component Rules

**DO:**
- One component per file. File name = component name.
- Type props with an explicit interface:
  ```typescript
  interface JobRowProps {
    job: Job;
    onDelete: (id: string) => void;
  }
  ```
- Export as named export (not default).
- `React.memo()` on list-item components.
- `data-testid` on every interactive element and key data display.
- `ConditionBadge` and `JobStatusBadge` are separate components — do not merge.

**DON'T:**
- Export multiple components from one file (private sub-components are fine).
- Use `React.FC<Props>` — type the function signature directly.
- Pass a new function reference on every render to a memoized child without
  `useCallback`.

---

## State Management Rules

**DO:**
- TanStack Query for all server state.
- Query keys:
  ```typescript
  ['jobs', { lifecycle_status, condition, sort, cursor }]  // list
  ['jobs', jobId]                                          // single
  ['jobs', jobId, 'history']                               // status history
  ['jobs', jobId, 'audit']                                 // audit log
  ['session']                                              // session
  ```
- `useInfiniteQuery` for the paginated list and audit log.
- `useState` only for pure UI state (modal open, form values).

**DON'T:**
- `useEffect` for data fetching (only for SSE `EventSource` setup).
- Store API response data in `useState`.
- Use React Context for server data.

---

## Optimistic Update Pattern

**Lifecycle transition:**
```typescript
useMutation({
  mutationFn: (vars) => api.patch(`/jobs/${vars.id}/`, {
    action: "transition",
    status_type: vars.newStatus,
    version: vars.version,
    notes: vars.notes,
  }),
  onMutate: async (vars) => {
    await queryClient.cancelQueries({ queryKey: ['jobs'] });
    const prev = queryClient.getQueryData(['jobs', vars.id]);
    queryClient.setQueryData(['jobs', vars.id], (old: Job) => ({
      ...old,
      lifecycle_status: vars.newStatus,
      version: old.version + 1,
    }));
    return { prev };
  },
  onError: (err, vars, ctx) => {
    queryClient.setQueryData(['jobs', vars.id], ctx?.prev);
    showErrorToast(err);
  },
  onSettled: (_, __, vars) => {
    queryClient.invalidateQueries({ queryKey: ['jobs', vars.id] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
  },
});
```

**Condition add/remove:** Same pattern; optimistically update `active_conditions`
and `current_statuses` arrays. Do not increment `version`.

**Delete:** Optimistically remove from list cache; restore on error.

**Rule:** Always implement `onMutate`, `onError`, and `onSettled`. Never use
`onSuccess` alone (refetch must happen even on error). Always restore from
snapshot in `onError`.

---

## SSE / useJobStream Hook

```typescript
// src/hooks/useJobStream.ts
function useJobStream(jobId: string, onEvent: (event: AuditEvent) => void): void {
  useEffect(() => {
    const es = new EventSource(`/api/jobs/${jobId}/stream/`);
    es.addEventListener("job_event", (e: MessageEvent) => {
      const result = AuditEventSchema.safeParse(JSON.parse(e.data));
      if (result.success) onEvent(result.data);
    });
    es.onerror = () => es.close();
    return () => es.close();
  }, [jobId, onEvent]);
}
```

On new event: call `queryClient.invalidateQueries({ queryKey: ['jobs', jobId] })`.
Do NOT apply the SSE payload directly to cache — always re-fetch from the server.

The `onEvent` callback passed to `useJobStream` must be wrapped in `useCallback`
to prevent the effect from re-running on every render.

---

## CSRF + Idempotency Injection (src/lib/api.ts)

```typescript
function getCsrfToken(): string {
  return document.cookie
    .split("; ")
    .find(r => r.startsWith("csrftoken="))
    ?.split("=")[1] ?? "";
}

api.interceptors.request.use((config) => {
  const method = config.method ?? "";
  if (["post", "patch", "delete", "put"].includes(method)) {
    config.headers["X-CSRFToken"] = getCsrfToken();
  }
  if (["post", "patch"].includes(method)) {
    config.headers["Idempotency-Key"] ??= crypto.randomUUID();
  }
  return config;
});
```

The mutation caller may pre-set `Idempotency-Key` in `config.headers` before the
interceptor runs (e.g., to reuse the same key for a retry).

---

## Accessibility Rules

**DO:**
- `aria-label` on every icon-only button.
- `JobStatusBadge`: `role="status"`, `aria-label="Lifecycle: RUNNING"`.
- `ConditionBadge`: `role="note"`, `aria-label="Condition: WARNING"`.
- Live audit stream container: `aria-live="polite"`.
- Job list: `role="list"` / `role="listitem"`.
- Return focus to trigger element when a panel or modal closes.

**DON'T:**
- Use `<div onClick>` instead of `<button>`.
- Rely on color alone to indicate status (always include a text label).
- Use `tabIndex` values other than `0` and `-1`.

---

## Styling Rules

**DO:**
- Tailwind CSS utility classes exclusively.
- Reusable class combinations as component-level constants, not separate CSS files.
- Extend `tailwind.config.js` for custom colors or spacing.

**DON'T:**
- Inline `style` props (except dynamic values like virtual row offsets).
- Create `.css` or `.module.css` files for component styling.
- Use `styled-components`, `emotion`, or `!important`.

---

## data-testid Requirements

Every interactive element and key data display needs a `data-testid`:

| Element                        | data-testid                              |
|--------------------------------|------------------------------------------|
| Job name input                 | `job-name-input`                         |
| Create job submit button       | `create-job-btn`                         |
| Job list container             | `job-list`                               |
| Individual job row             | `job-row-{id}`                           |
| Job name in row                | `job-name-{id}`                          |
| Lifecycle status badge         | `job-lifecycle-status-{id}`              |
| Condition chip                 | `job-condition-{id}-{condition}`         |
| Lifecycle transition button    | `transition-btn-{id}`                    |
| Add condition button           | `add-condition-btn-{id}`                 |
| Remove condition button        | `remove-condition-btn-{id}-{condition}`  |
| Delete button                  | `delete-job-btn-{id}`                    |
| View history button            | `view-history-btn-{id}`                  |
| History panel                  | `history-panel`                          |
| View audit button              | `view-audit-btn-{id}`                    |
| Audit panel                    | `audit-panel`                            |
| Audit entry                    | `audit-entry-{auditId}`                  |
| Live event stream feed         | `event-stream-feed`                      |
| Lifecycle status filter        | `status-filter`                          |
| Condition filter               | `condition-filter`                       |
| Sort control                   | `sort-control`                           |
| Error boundary fallback        | `error-boundary-fallback`                |
| Error toast                    | `error-toast`                            |
| Form validation error          | `name-validation-error`                  |

---

## Folder Discipline

- `src/components/` — UI components only (no hooks, no API calls)
- `src/hooks/` — custom hooks only (no JSX)
- `src/lib/` — non-React utilities (axios instance, query client)
- `src/types/` — Zod schemas + inferred TypeScript types only
- No other top-level directories under `src/`

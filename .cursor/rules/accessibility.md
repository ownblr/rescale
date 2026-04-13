# Cursor Rule: Accessibility (WCAG 2.1 AA)

> Reference: SPEC.md §12 — the Job Management Dashboard must be usable by keyboard
> and screen reader users. Target: WCAG 2.1 AA compliance on all interactive elements.

---

## Core Principles

1. **Perceivable** — information is available to all users, not just mouse users
2. **Operable** — all functionality is available via keyboard
3. **Understandable** — UI communicates state clearly without relying on color alone
4. **Robust** — works with assistive technologies (screen readers, voice control)

---

## Semantic HTML Rules

**DO:**
- Use `<button>` for clickable actions (not `<div>`, `<span>`, or `<a>` without `href`).
- Use `<ul>`/`<li>` for the job list with `role="list"` / `role="listitem"`.
- Use `<form>` with a `<label>` for every input.
- Use `<header>`, `<main>`, `<nav>` landmark elements for page structure.

**DON'T:**
- `<div onClick={...}>` — use `<button>` instead.
- `<a href="#">` as a button — use `<button type="button">`.
- Skip heading levels (e.g., `<h1>` → `<h3>` with no `<h2>`).
- Use tables for non-tabular data layout.

```tsx
// CORRECT
<button
  type="button"
  onClick={handleDelete}
  aria-label={`Delete job ${job.name}`}
  data-testid={`delete-job-btn-${job.id}`}
>
  <TrashIcon aria-hidden="true" />
</button>

// WRONG
<div onClick={handleDelete} className="cursor-pointer">
  <TrashIcon />
</div>
```

---

## ARIA Rules

**Labels — every interactive element must have an accessible name:**
```tsx
// Icon-only button
<button aria-label="Delete job Fluid Dynamics Simulation">
  <TrashIcon aria-hidden="true" />   // hide decorative icon from screen readers
</button>

// Status badge
<span
  role="status"
  aria-label={`Lifecycle status: ${job.lifecycle_status}`}
  data-testid={`job-lifecycle-status-${job.id}`}
>
  {job.lifecycle_status}
</span>

// Condition chip
<span
  role="note"
  aria-label={`Condition: ${condition}`}
  data-testid={`job-condition-${job.id}-${condition}`}
>
  {condition}
</span>
```

**Live regions — for dynamically updated content:**
```tsx
// Audit event stream (polite = doesn't interrupt current speech)
<div
  aria-live="polite"
  aria-label="Live event stream"
  data-testid="event-stream-feed"
>
  {events.map((e) => <AuditEntry key={e.id} event={e} />)}
</div>

// Toast notifications (assertive = interrupts for important errors)
<div role="alert" aria-live="assertive" data-testid="error-toast">
  {errorMessage}
</div>
```

**Loading states:**
```tsx
<button
  disabled={isPending}
  aria-disabled={isPending}
  aria-busy={isPending}
>
  {isPending ? "Saving..." : "Save"}
</button>
```

---

## Keyboard Navigation Rules

Every workflow must be completable without a mouse:

| Workflow | Keys |
|---------|------|
| Focus job list | `Tab` |
| Navigate between jobs | `↑` / `↓` arrow keys |
| Open job detail | `Enter` |
| Close panel/modal | `Escape` |
| Activate button | `Enter` or `Space` |
| Navigate form fields | `Tab` / `Shift+Tab` |

**Focus management rules:**
- When a panel or modal opens, move focus to the first focusable element inside it.
- When a panel or modal closes, return focus to the element that opened it.
- After a job is deleted, move focus to the next job row (or previous if last).
- Never trap focus outside of a modal (focus must not escape a modal; focus must
  not be trapped inside a non-modal panel).

```tsx
// Focus first element when panel opens
const panelRef = useRef<HTMLDivElement>(null);
useEffect(() => {
  if (isOpen) {
    panelRef.current?.querySelector<HTMLElement>("[tabindex], button, input")?.focus();
  }
}, [isOpen]);

// Return focus to trigger when panel closes
const triggerRef = useRef<HTMLButtonElement>(null);
useEffect(() => {
  if (!isOpen) {
    triggerRef.current?.focus();
  }
}, [isOpen]);
```

**tabIndex rules:**
- Only use `tabIndex={0}` (focusable, natural order) or `tabIndex={-1}` (focusable
  programmatically, not in tab order).
- Never use positive `tabIndex` values (breaks natural tab order).

---

## Color and Visual Rules

**Never rely on color alone to convey meaning:**
```tsx
// CORRECT — color + text label + shape
<span className="bg-green-100 text-green-800 rounded-full px-2 py-0.5">
  COMPLETED
</span>

// WRONG — color only (invisible to color-blind users)
<span className="bg-green-500 rounded-full w-3 h-3" />
```

**Status color mapping** (accessible contrast ratios, WCAG AA):
| Status | Background | Text | Ratio |
|--------|-----------|------|-------|
| PENDING | `yellow-100` | `yellow-800` | ≥ 4.5:1 |
| RUNNING | `blue-100` | `blue-800` | ≥ 4.5:1 |
| COMPLETED | `green-100` | `green-800` | ≥ 4.5:1 |
| FAILED | `red-100` | `red-800` | ≥ 4.5:1 |
| CANCELLED | `gray-100` | `gray-700` | ≥ 4.5:1 |

**Rule:** Do not use Tailwind `*-400` or lighter text on white backgrounds —
insufficient contrast ratio. Use `*-700` or darker for text.

---

## Form Accessibility

```tsx
// CORRECT
<div>
  <label htmlFor="job-name" className="block text-sm font-medium text-gray-700">
    Job name
  </label>
  <input
    id="job-name"
    name="name"
    type="text"
    aria-required="true"
    aria-invalid={!!errors.name}
    aria-describedby={errors.name ? "name-error" : undefined}
    data-testid="job-name-input"
  />
  {errors.name && (
    <p id="name-error" role="alert" data-testid="name-validation-error">
      {errors.name}
    </p>
  )}
</div>

// WRONG — no label association
<input placeholder="Job name" />
```

**Rules:**
- Every `<input>` must have an associated `<label>` via `htmlFor`/`id`.
- Validation errors must be associated with their input via `aria-describedby`.
- Required fields must have `aria-required="true"`.
- Invalid fields must have `aria-invalid="true"` when validation fails.

---

## Disabled State Rules

```tsx
// CORRECT — disabled AND aria-disabled for assistive tech
<button
  disabled={!canTransition}
  aria-disabled={!canTransition}
  title={!canTransition ? "No valid transitions from this state" : undefined}
>
  Transition
</button>
```

**Rule:** Always set both `disabled` and `aria-disabled` together. `disabled` alone
removes the element from the accessibility tree in some screen readers.

---

## Testing Accessibility

Every component must be testable for basic accessibility using React Testing Library:

```typescript
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

test("delete button has accessible label", () => {
  render(<JobRow job={mockJob} />);
  expect(screen.getByRole("button", { name: /delete job/i })).toBeInTheDocument();
});

test("status badge is announced to screen readers", () => {
  render(<StatusBadge status="RUNNING" jobId="abc" />);
  expect(screen.getByRole("status")).toHaveAccessibleName(/lifecycle status: running/i);
});
```

**Rule:** Every interactive element added must have a corresponding accessibility
test in `__tests__/components/`. Verify with `getByRole` — if you can't find it by
role, the element's semantics are wrong.

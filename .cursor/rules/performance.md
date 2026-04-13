# Cursor Rule: Performance

> Reference: SPEC.md §13, §19 — the application must handle millions of jobs
> efficiently. Every query, pagination choice, and rendering decision is made
> with this scale in mind.

---

## The Non-Negotiable Rules

1. **Never use offset pagination** (`LIMIT n OFFSET m`) on the jobs list.
2. **Never introduce an N+1 query** in any list endpoint.
3. **Never render all rows to the DOM** — virtual scrolling only for lists.
4. **Never fetch unbounded querysets** — every queryset must have a `.limit()` or paginator.

---

## Cursor Pagination (Backend)

Cursor pagination uses a `(created_at, id)` composite key encoded as an opaque
base64 string. Cost is O(log n) regardless of dataset size.

```python
# CORRECT — seek-based cursor
def _apply_cursor(qs, cursor: str | None, sort: str):
    if not cursor:
        return qs
    decoded = _decode_cursor(cursor)   # {"created_at": "...", "id": "..."}
    if sort == "-created_at":
        return qs.filter(
            Q(created_at__lt=decoded["created_at"]) |
            Q(created_at=decoded["created_at"], id__lt=decoded["id"])
        )
    ...

# WRONG — offset pagination (O(n) scan)
jobs = Job.objects.all()[page * page_size : (page + 1) * page_size]
```

**Rules:**
- Page size: 50 (configurable via `PAGE_SIZE` Django setting, default 50).
- Cursor encodes `(created_at, id)` — stable across concurrent inserts.
- Always return `next` and `prev` cursors in list responses.
- Cursor is base64-encoded JSON — opaque to the client.
- Never expose raw timestamps or UUIDs as pagination tokens.

---

## N+1 Prevention (Backend)

Every list endpoint must use `prefetch_related` to load related data in a
fixed number of queries regardless of page size.

```python
# CORRECT — 2 queries regardless of page size
queryset = (
    Job.objects.filter(is_deleted=False)
    .prefetch_related(
        Prefetch(
            "statuses",
            queryset=JobStatus.objects.filter(is_active=True),
            to_attr="active_statuses_cache",
        )
    )
    .order_by("-created_at", "-id")
)

# WRONG — N+1: one extra query per job
for job in jobs:
    job.current_conditions = job.statuses.filter(is_active=True, category="CONDITION")
```

**Query budget per list request:**
- Query 1: paginated `Job` rows (with cursor seek)
- Query 2: `JobStatus` prefetch for all jobs on the page
- Total: exactly 2 queries, regardless of page size

**Rule:** Add a `@pytest.mark.django_db` test that asserts `num_queries == 2`
using Django's `assertNumQueries` context manager for the list endpoint.

---

## Denormalized Fields (Backend)

`Job.lifecycle_status` is a denormalized mirror of the active LIFECYCLE `JobStatus`.

**Why:** Avoids a subquery or join on every list row to find the latest status.

**Cost:** One extra `UPDATE` on `Job` during every lifecycle transition (acceptable).

**Rule:**
- Never add a second denormalized field without documenting it in SPEC.md.
- `lifecycle_status` is **only** updated inside `transition_job()` in services.py.
- Do NOT use `lifecycle_status` as a filter in migrations — always read from `JobStatus`
  for historical queries.

---

## Database Index Strategy

Every filter and sort used in a queryset must have a supporting index declared in
`class Meta: indexes`.

```python
class Meta:
    indexes = [
        # List query: sort by created_at, id
        models.Index(fields=["-created_at", "-id"], name="job_created_desc_idx"),
        # Filter by lifecycle_status (common filter)
        models.Index(fields=["lifecycle_status"], name="job_lifecycle_idx"),
        # Condition lookups
        models.Index(fields=["job", "category", "is_active"], name="jobstatus_active_condition_idx"),
        # Audit log lookups by job
        models.Index(fields=["job", "-created_at"], name="audit_job_created_idx"),
        # Idempotency key lookup
        models.Index(fields=["cache_key"], name="idempotency_cache_key_idx"),
    ]
```

**Rule:** When adding a new filter or sort param to an endpoint, add the index
in the same migration. Never add a filter without an index.

---

## Virtual Scrolling (Frontend)

The job list **must** use TanStack Virtual. Never render all job rows to the DOM.

```typescript
// CORRECT — only visible rows rendered
import { useVirtualizer } from "@tanstack/react-virtual";

const rowVirtualizer = useVirtualizer({
  count: jobs.length,
  getScrollElement: () => parentRef.current,
  estimateSize: () => 56,        // estimated row height in px
  overscan: 5,                   // render 5 extra rows above/below viewport
});

return (
  <div ref={parentRef} style={{ overflow: "auto", height: "600px" }}>
    <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: "relative" }}>
      {rowVirtualizer.getVirtualItems().map((virtualRow) => (
        <JobRow
          key={jobs[virtualRow.index].id}
          job={jobs[virtualRow.index]}
          style={{ position: "absolute", top: virtualRow.start }}
        />
      ))}
    </div>
  </div>
);

// WRONG — renders all rows (crashes at scale)
return jobs.map((job) => <JobRow key={job.id} job={job} />);
```

**Rules:**
- `overscan: 5` minimum — prevents visible blank rows on fast scroll.
- `estimateSize` should reflect the actual rendered row height (measure if unsure).
- Combine with `useInfiniteQuery` — fetch next page when the last virtual row is
  within 10 rows of the end.

---

## Infinite Query + Virtual Scroll Integration

```typescript
const { data, fetchNextPage, hasNextPage } = useInfiniteQuery({
  queryKey: ["jobs", filters],
  queryFn: ({ pageParam }) => api.getJobs({ ...filters, cursor: pageParam }),
  getNextPageParam: (lastPage) => lastPage.next ?? undefined,
  initialPageParam: undefined,
});

// Flatten pages into a single array for the virtualizer
const allJobs = data?.pages.flatMap((page) => page.results) ?? [];

// Trigger next page fetch when virtualizer approaches end
useEffect(() => {
  const lastItem = rowVirtualizer.getVirtualItems().at(-1);
  if (!lastItem) return;
  if (lastItem.index >= allJobs.length - 10 && hasNextPage) {
    fetchNextPage();
  }
}, [rowVirtualizer.getVirtualItems(), hasNextPage]);
```

---

## React Performance Rules

**DO:**
- `React.memo()` on `JobRow` — it renders thousands of times as the list scrolls.
- `useCallback` on every handler passed as a prop to a memoized component.
- `useMemo` on expensive derived values (e.g., filtering/sorting a large array).
- Debounce filter inputs by 300ms before triggering a new API query.

**DON'T:**
- Define inline functions as props to memoized components (breaks memo).
- Re-sort or re-filter a large array on every render without `useMemo`.
- Trigger a new query on every keystroke in a filter input.

---

## Query Invalidation Strategy

Prefer **targeted invalidation** over broad invalidation:

```typescript
// CORRECT — only invalidate what changed
queryClient.invalidateQueries({ queryKey: ["jobs", jobId] });  // single job
queryClient.invalidateQueries({ queryKey: ["jobs"] });          // list (status changed)

// AVOID — nukes all cached data unnecessarily
queryClient.invalidateQueries();
queryClient.clear();
```

**Rule:** After a mutation, invalidate only the query keys that could have changed.
Broad invalidation causes UI flicker and unnecessary network requests.

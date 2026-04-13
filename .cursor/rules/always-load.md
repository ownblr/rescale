# Always Load These Files

For every prompt in this project, automatically read and apply:
- SPEC.md (source of truth for all decisions)
- .cursor/rules/general.md (universal rules including test-while-building)
- .cursor/rules/backend.md (when touching anything in /backend)
- .cursor/rules/frontend.md (when touching anything in /frontend)
- .cursor/rules/testing.md (when touching anything in /e2e)
- .cursor/rules/docker.md (when touching Dockerfile, docker-compose, Makefile)
- .cursor/rules/api-contracts.md (when touching serializers, Zod schemas, or TypeScript types)
- .cursor/rules/performance.md (when touching queries, pagination, or list rendering)
- .cursor/rules/observability.md (when touching logging, middleware, or audit logic)
- .cursor/rules/security.md (when touching auth, sessions, CSRF, rate limiting, or env vars)
- .cursor/rules/accessibility.md (when touching any React component or HTML output)

After every response, append an entry to PROMPTS.md using this exact format:

## Prompt [NNN] - [Short Title]
Date: [today's date]
Prompt: [the user's exact prompt]
Files changed: [list every file created or modified]
Issues encountered: [anything that was ambiguous or problematic]
Fixes applied: [any corrections made during generation]
---
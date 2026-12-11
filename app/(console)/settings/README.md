# Settings routes

Authenticated Settings overview and direct administration routes.

## Members

| File | Responsibility |
|------|----------------|
| `page.tsx` | Server-rendered Settings overview with admin-gated management entries. |
| `machine-principals/page.tsx` | Machine-principal lifecycle route. |
| `query-approvals/page.tsx` | Controlled query access & export approval workflow route (`/settings/query-approvals`). |
| `query-disclosure-policies/page.tsx` | Query disclosure policy route. |
| `im-callbacks/page.tsx` | Admin IM Interactive Callbacks & Operator IM Identity bindings route (`/settings/im-callbacks`). |
| `ci-integrations/page.tsx` | Admin CI/CD Webhook Integrations route (`/settings/ci-integrations`). |
| `compliance/page.tsx` | Admin SOC2 / ISO 27001 Compliance Audit Center route (`/settings/compliance`). |

## Interfaces

- `/settings` exposes configuration and administration discovery.
- `/settings/machine-principals` exposes administrator-only credential lifecycle management.

## Dependencies

- Upstream: `next-intl` server translations and Settings services.
- Downstream: Settings components and authenticated console navigation.

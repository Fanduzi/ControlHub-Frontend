# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev          # Next.js dev server (Turbopack) on :3000
npm run build        # Production build
npm run lint         # ESLint
npm run test         # Vitest unit/component tests
npx vitest run tests/lib/view-models.test.ts   # Single test file
npm run test:e2e     # Playwright E2E tests (requires backend on :8080)
npm run release:local # Full local gate (runtime, typecheck, lint, test, build, contracts)
```

## Architecture

**Next.js 16 App Router** + TypeScript strict + Tailwind v4 + shadcn `base-nova` (`@base-ui/react`).

### Data Flow

```
Backend API (:8080)
  → Same-origin Console BFF (/api/proxy, HttpOnly sealed Operator Session)
  → services/*.ts          (typed fetch via api-client.ts, no client Bearer token)
  → lib/view-models.ts     (transforms wire types → view models with joined lookups)
  → Page components        (server components call view-model functions directly)
  → Feature components     (client components consume view-model props)
```

Server components in `app/(console)/*/page.tsx` call view-model functions which internally fetch from the API and transform data. Client components (tables, sheets, forms) receive pre-built view models as props.

### Route Structure

- `app/login/` — standalone auth page
- `app/(console)/` — route group with shared `ConsoleLayout` (`OperatorSessionProvider` → `EnvironmentProvider` → `AppShell`)
- All console pages are server components that call `listXxxViewModels()` from `lib/view-models.ts`

### Provider Stack

`AppProviders` wraps the root (`NextIntlClientProvider` → `ThemeProvider` → `AccentProvider` → `TooltipProvider`); `app/(console)/layout.tsx` seeds `OperatorSessionProvider` from the server-side HttpOnly session cookie, then mounts `EnvironmentProvider` → `AppShell` (`ByoaCopilotProvider`).

### Detail Sheet Pattern

Table rows set `selectedResource` state → renders `ResourceDetailSheetLoader` which lazy-fetches profile/relations/audits → displays in a shadcn `Sheet` (right-side panel). Used identically on `/resources` and `/databases`.

## Key Conventions

- **Default locale is `zh-CN`**, not English. Locale set via `controlhub.locale` cookie. All user-facing strings live in `messages/{zh-CN,en}.json`.
- **Authentication** uses a same-origin Console BFF. The Backend Bearer Credential stays exclusively inside the AES-256-GCM sealed HttpOnly Operator Session cookie (never in browser storage or readable cookies). `app/(console)/layout.tsx` seeds non-secret display identity/role into `OperatorSessionProvider` for presentation hints only; protected routes and mutations remain enforced server-side (`proxy.ts` + backend RBAC).
- **API responses**: `{ items: T[] }` for lists, camelCase fields. 404 returns `null` from service functions.
- **Tailwind v4** uses inline `@theme` in `globals.css`, not `tailwind.config.ts`.
- **shadcn components** use `@base-ui/react` under the hood, not Radix. Use `data-slot` attributes for test selectors.
- **Colors**: OKLCH color space in CSS variables. Accent system (blue/purple/emerald/amber) via `data-accent` attribute.

## Environment

See `.env.example` for the full list of required and optional environment variables.

- `CONTROLHUB_API_BASE_URL` defaults to `http://localhost:8080` for server-side BFF calls.
- `CONTROLHUB_BACKEND_DIR` (optional) points local contract/release gates at a sibling checkout of `Fanduzi/ControlHub-Backend`.
- E2E operator identities come only from explicit per-run fixture provisioning (`E2E_FIXTURE_ADMIN_*` / `E2E_FIXTURE_EDITOR_*` env via the backend `cmd/e2e-fixture-bootstrap` seam, gated by `CONTROLHUB_E2E_FIXTURE_MODE=1` and a dedicated disposable `*_e2e` metadata DSN).

## Testing

- **Unit tests** in `tests/` with Vitest + jsdom + testing-library. Mock service functions with `vi.mock()`, wrap renders in `NextIntlClientProvider`.
- **E2E tests** in `e2e/` with Playwright (Chromium only). **Always use `loginViaUI()` for SSR console pages** — it navigates through the real login form with the provisioned fixture identity and establishes the HttpOnly BFF session. Tests set the English locale cookie.
- Vitest excludes `e2e/**` — the two runners must not cross paths.

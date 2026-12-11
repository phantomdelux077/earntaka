# EarnTaka

EarnTaka is a rewards/offerwall platform. This repository is being migrated incrementally to a React admin workspace while preserving the existing user-facing website and Supabase services.

## Repository areas

- `apps/admin`: React + Vite + TypeScript + Tailwind admin application.
- `apps/admin/mock`: development-only fixtures; never authoritative financial data.
- `workers`: Cloudflare Worker entry point for trusted server operations.
- `supabase/migrations`: versioned database schema changes.
- `supabase/functions`: existing Supabase Edge Functions.
- `.github/workflows`: CI validation and deployment workflows.

## Local setup

Requirements: Node.js 22+, npm, and (for database work) Supabase CLI.

1. Copy `.env.example` to `apps/admin/.env.local`.
2. Fill in the Supabase project URL and publishable key only.
3. Run `npm install`.
4. Run `npm run admin:dev`.
5. Run `npm run admin:typecheck` and `npm run admin:build`.

The admin app uses the `/admin/` base path. The existing static user website and static admin are preserved during this staged migration.

## Environment variable names

Browser-safe variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Deployment identifiers:
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_PAGES_PROJECT`
- `CLOUDFLARE_WORKER_NAME`
- `SUPABASE_PROJECT_ID`

Worker secret names (configure with Cloudflare Worker secret management, never in browser variables):
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (secret)
- `SUPABASE_PUBLISHABLE_KEY` (configure as a Worker variable or secret; never commit a live value)
- Provider-specific signing secrets, only when the provider integration is configured.

Never commit service-role keys, payment/offerwall API keys, webhook signing secrets, or real credentials.

## Database and security

- Apply reviewed migrations in order.
- New public-schema tables enable RLS and are server-write-only by default.
- Webhook handlers must verify provider signatures before writes and enforce idempotency.
- Admin MFA is based on Supabase TOTP and AAL2; privileged actions must independently verify role and assurance.
- User withdrawals remain Litecoin (LTC) only.
- Provider accruals and provider receipts are not interchangeable with cleared cash.
- Supabase generated TypeScript types live at `apps/admin/src/types/supabase.ts`.

## Deployment

- GitHub Actions runs admin TypeScript validation and production build on pushes and pull requests to `main`.
- Cloudflare Pages currently has Git-based automatic deployments. Its production build/output configuration must be deliberately updated to combine the existing static site with the new admin build before switching production traffic.
- Deploy the Worker separately with Wrangler only after its routes, secrets and security tests are configured.
- Preview deployments must not use production secrets or permit real payout operations.

No payment, refund, payout-provider, KYC or offerwall callback integration is activated by this scaffold.

Foundation review: dashboard implementation is gated on owner approval.

# EarnTaka React frontend (preview)

The React/Vite app is isolated at `/next/`. The current production homepage and administrator panel remain separate.

## Existing Supabase project

The app uses the same public Supabase project URL and publishable key as the current EarnTaka website. These are browser-safe public client settings; never use a `service_role` or `sb_secret_` key in this app.

For local development, copy `.env.example` to `.env.local` if you want to override the built-in public defaults.

## Local development

From the repository root:

```sh
npm install
npm run web:dev
```

Vite serves the development site at its local URL. For a production-path preview:

```sh
npm run web:typecheck
npm run web:build
npm run build:pages
```

## Supabase Auth URL setup (required for email links)

In Supabase Dashboard, open **Authentication → URL Configuration**.

- Keep the Site URL set to the existing production website URL.
- Add the exact production redirect URLs:
  - `https://earntaka.pages.dev/next/`
  - `https://earntaka.pages.dev/next/reset-password`
- For Cloudflare Pages branch previews, add the narrow wildcard:
  - `https://*.earntaka.pages.dev/next/**`
- For local testing, add:
  - `http://localhost:5173/next/**`

Do not replace the existing Site URL or remove current redirect URLs. Save changes. The exact production paths are preferred; wildcard is only for branch previews and local testing.

## Current migration boundary

Email/password sign-up, sign-in, session persistence, email confirmation return, password reset and password update are connected to the existing Supabase Auth project. Wallet, ledger, offers, referrals, notifications, support and LTC cashout screens are not yet migrated into this React app. Until those screens are migrated and tested, users should continue using the current website for those functions.

## Deployment

Cloudflare Pages uses `npm run build:pages`. This preserves the current static site, builds the existing admin app to `dist/admin`, and builds this React app to `dist/next`. The root `_redirects` file sends deep links under `/next/` to the React app. Do not change the production domain's build configuration manually; the repository's Pages build command is the source of truth.

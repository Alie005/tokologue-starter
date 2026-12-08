# Tokologue

available at: https://alie005.github.io/tokologue-starter/

Tokologue is a digital catalogue and order-management platform. It helps sellers present products, receive structured customer orders, manage inventory and track fulfilment — while buyers and sellers continue arranging payment and delivery independently.

This repository is the **initial development foundation**, not a finished product. The dashboard currently contains starter UI only. Authentication, database access and business workflows have not yet been implemented.

## Technology

- React + TypeScript + Vite
- Tailwind CSS
- Supabase (planned backend: PostgreSQL, Auth, Storage, Edge Functions)
- TanStack Query (server-state foundation)
- Cloudflare Pages (planned frontend hosting)

## Requirements

- Node.js 20.19+ or 22.12+
- npm 10+

## Get started

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open the local URL printed by Vite.

The app runs without Supabase credentials. Supabase features should remain disabled until a project is configured.

## Useful commands

```bash
npm run dev       # Local development
npm run typecheck # TypeScript checks
npm run lint      # ESLint
npm run build     # Production build
npm run check     # Typecheck + lint + build
npm run preview   # Preview production build
```

## Repository layout

```text
.
├── .kilocode/rules/project.md   # Persistent coding-agent instructions
├── docs/                        # Product and engineering documentation
├── public/
├── src/
│   ├── app/                     # App providers and app-level setup
│   ├── components/              # Shared UI components
│   ├── features/                # Feature-oriented modules
│   ├── lib/                     # Shared utilities and integrations
│   ├── styles/                  # Global styles
│   ├── App.tsx
│   └── main.tsx
├── supabase/
│   └── migrations/              # Version-controlled SQL migrations
└── ...
```

## Before using Kilo Code

1. Open this folder in VS Code.
2. Read `docs/START_HERE.md`.
3. Review `docs/PRD.md`, `docs/TECHNICAL_BLUEPRINT.md` and `docs/IMPLEMENTATION_PLAN.md`.
4. Initialize a Git repository and make the initial commit.
5. Ask Kilo Code to inspect the repository and propose the first task from Phase 0. It should not start a broad implementation without a scoped task.

The persistent instructions in `.kilocode/rules/project.md` explain how Kilo Code should work in this project.

## Supabase setup

The client integration is intentionally environment-driven. Add your Supabase project URL and public anon/publishable key to `.env.local` when the project is created.

**Never put a Supabase service-role key in a browser environment variable or frontend source file.** Privileged operations belong on trusted server-side code.

Database schema must be introduced through reviewed SQL migrations in `supabase/migrations/`.

## Product boundaries for the initial release

- No customer accounts.
- No customer product-payment processing by Tokologue.
- No delivery-provider integration.
- No automated email, SMS or WhatsApp order/status notifications.
- Phone OTP verification is still required at checkout.
- Sellers manage orders through the dashboard; customers use private guest tracking links.

See `docs/PRD.md` for the current product baseline and open decisions.

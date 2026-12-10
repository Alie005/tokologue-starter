# Tokologue — Database Foundation (Phase 1)

This document describes the Phase 1 database schema, ownership model, Row Level
Security (RLS) and migration workflow. It implements the data foundation defined
in `TECHNICAL_BLUEPRINT.md` §5–§6 and `IMPLEMENTATION_PLAN.md` Phase 1. Product,
inventory, order, billing and complaint tables are intentionally **not** created
yet.

## Conventions

- **Primary keys:** `uuid` via `gen_random_uuid()` (pgcrypto).
- **Timestamps:** `timestamptz`, defaulting to `now()` (UTC). `updated_at`
  columns are maintained by a `set_updated_at` trigger.
- **Identifiers:** `snake_case`.
- **Money:** not applicable in this phase; future money columns must use integer
  minor units or exact decimals (never floating point).
- **RLS:** enabled on every table; no public/anon access is granted in this phase.
- **Migrations:** version-controlled SQL under `supabase/migrations/`, named
  `YYYYMMDDHHMMSS_description.sql` (UTC timestamp + snake_case description).

## Entities and relationships

```
auth.users (Supabase Auth)
   │ 1
   │
   ▼ 1
profiles ─────────────┐
   │                  │ owner_profile_id
   │ N                ▼
   │            seller_accounts
   │ N            │ 1
   ▼              │
seller_account_users ─┘
   (profile_id, seller_account_id)   seller_accounts 1 ── N shops
```

- **profiles** — one row per authenticated user (`id` = `auth.users.id`).
  `display_name`, timestamps. A profile is created automatically by an
  `AFTER INSERT` trigger on `auth.users`
  (`202612030001_phase2_profile_on_signup.sql`, `SECURITY DEFINER`, idempotent
  via `ON CONFLICT (id) DO NOTHING`). Creating a profile also **automatically
  creates the seller account** (`202612030003_phase2_auto_seller_account.sql`),
  which in turn creates the owner membership — there is no manual seller-account
  registration step. If the account is ever missing, the UI offers an
  exceptional recovery flow (idempotent create). Profiles that predate the
  auto-create trigger are backfilled by
  `202612030004_phase2_backfill_seller_accounts.sql` (idempotent, one account
  per profile, owner membership via the existing trigger).
- **seller_accounts** — the seller's business identity. `owner_profile_id`
  references the creating profile. A seller account may own **unlimited** shops
  (no count limit). Each profile has **at most one** seller account (unique
  constraint on `owner_profile_id`, migration
  `202612030002_phase2_unique_seller_account.sql`).
- **seller_account_users** — explicit membership/authorization path. Composite PK
  `(seller_account_id, profile_id)` with `role` in (`owner`, `admin`, `member`).
  The owner is inserted automatically by an `AFTER INSERT` trigger on
  `seller_accounts`.
- **shops** — independently managed entities belonging to one seller account.
  `slug` is a stable, unique public URL segment; `status` is one of `draft`,
  `published`, `unlisted`, `temporarily_closed`, `suspended`, `deleted`
  (shop lifecycle is separate from subscription state, which is not modelled yet).

## Ownership and authorization model

- An authenticated user has exactly one `profiles` row.
- A `seller_account` is created by a user, who becomes its `owner` member.
- Membership in `seller_account_users` is the authorization path to a seller
  account and its shops.
- Authorization is enforced **server-side** by RLS. The frontend is never
  trusted for access control.

Two `SECURITY DEFINER` helper functions centralize checks and avoid recursive
RLS evaluation (both pin `search_path = public`):

- `public.is_seller_account_member(account, user)`
- `public.is_seller_account_owner(account, user)`

## RLS policies

| Table | Select | Insert | Update | Delete |
|-------|--------|--------|--------|--------|
| `profiles` | own (`id = auth.uid()`) | own | own | — |
| `seller_accounts` | member | owner (`owner_profile_id = auth.uid()`) | owner | owner |
| `seller_account_users` | member | owner only | — | owner only |
| `shops` | member | member | member | member |

Notes:

- The owner's `seller_account_users` row is written by a `SECURITY DEFINER`
  trigger, so it is not blocked by the `seller_account_users` policies.
- There are **no** `anon`/public policies. Public catalogue access must be added
  deliberately in a later phase (discovery), exposing only customer-safe data.

## Table privileges (grants)

Row access is enforced by RLS, but statements still need table-level privileges.
`supabase/migrations/202612020002_phase1_grants.sql` grants the minimum required
by the policies, to `authenticated` only (nothing to `anon`):

| Table | Granted to `authenticated` | Policy rationale |
|-------|----------------------------|------------------|
| `profiles` | `select, insert, update` | select/insert/update own; no delete policy |
| `seller_accounts` | `select, insert, update, delete` | select by member; insert/update/delete by owner |
| `seller_account_users` | `select, insert, delete` | select by member; insert/delete by owner; no update policy |
| `shops` | `select, insert, update, delete` | all CRUD by members |

`TRUNCATE`, `REFERENCES`, `TRIGGER` and any `anon` grants are intentionally
omitted. Grants do not bypass RLS — they only allow the statement to run; rows
remain filtered by the policies above.

### Explicit privilege restrictions

Supabase/PostgreSQL default table ACLs also grant `REFERENCES`, `TRIGGER`,
`TRUNCATE` and `MAINTAIN` to `anon`/`authenticated`.
`supabase/migrations/202612020003_phase1_restrict_privileges.sql` tightens this:

- `anon`: **all** privileges revoked on the four tables (no access; RLS has no
  anon policies).
- `authenticated`: only `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` revoked;
  the intended `SELECT`/`INSERT`/`UPDATE`/`DELETE` grants are preserved.

Expected final ACLs (owner privileges unchanged):

| Table | `anon` | `authenticated` |
|-------|--------|-----------------|
| `profiles` | none | `SELECT, INSERT, UPDATE` |
| `seller_accounts` | none | `SELECT, INSERT, UPDATE, DELETE` |
| `seller_account_users` | none | `SELECT, INSERT, DELETE` |
| `shops` | none | `SELECT, INSERT, UPDATE, DELETE` |

Project-wide default privileges are not modified. Requires PostgreSQL 17+
(`MAINTAIN`). RLS remains the row-level gate.

## Phase 3 shop lifecycle and public access

The Phase 3 migrations extend the initial schema with stable shop slugs,
descriptions, approved social-link fields, publication timestamps, and a
seller-account-level 30-day trial. `public.get_published_shop_by_slug(text)` is
the narrow public read API: it returns only name, slug, description, and social
links for an exact matching shop whose status is `published`. Anonymous users
do not receive direct `SELECT` access to `public.shops`.

The seller explicitly changes a Draft shop to Published. The publication
trigger sets `published_at` once and starts `seller_accounts.trial_started_at`
once, on the seller account's first publication. Other shops share that trial;
renaming, deleting, or changing shop lifecycle state does not reset it. Sellers
may use the supported Draft, Published, Unlisted, and Temporarily closed
transitions. Suspended and Deleted states are reserved for trusted moderation
or soft-deletion workflows.

Migration `202612100001_phase3_lifecycle_and_trial_status.sql` adds the
moderator RPCs, private lifecycle audit/state tables, safe social-link
validation, soft deletion, and a membership-checked trial-status RPC. Moderator
authorization uses the trusted Supabase Auth
`app_metadata.platform_role = 'platform_moderator'` claim; the frontend check
is only a UI gate, and the RPCs enforce authorization in the database.
`supabase/tests/phase3_integrated_regression.sql` is the rollback-only
cross-feature SQL regression and requires all Phase 3 migrations to be applied
before execution. Source definitions and frontend tests do not establish that
the new migration has been applied or that SQL behavior has passed in staging.

## Deployment status (Phase 1)

Phase 1 migrations are applied to both Supabase environments and the RLS test
suite passes in each. This records **database foundation completion only** — it is
not a full security audit or production launch readiness.

Migrations (applied in order):

1. `202612020001_phase1_identity_shops.sql` — tables, helpers, triggers, RLS.
2. `202612020002_phase1_grants.sql` — `authenticated` table grants.
3. `202612020003_phase1_restrict_privileges.sql` — revoke `anon` and unintended
   `authenticated` privileges.

Environments:

- **Staging** — `tokologue-staging` (ref `koqokicttxpspgwsvutf`): all three
  applied; final ACL verification passed; `supabase/tests/rls_phase1.sql` passed.
- **Production** — `tokologue` (ref `vyogotwoetadlekygsvw`): all three applied;
  final ACL verification passed; `supabase/tests/rls_phase1.sql` passed.

Verified final permissions:

- `profiles`: `authenticated` SELECT, INSERT, UPDATE.
- `seller_accounts`: `authenticated` SELECT, INSERT, UPDATE, DELETE.
- `seller_account_users`: `authenticated` SELECT, INSERT, DELETE.
- `shops`: `authenticated` SELECT, INSERT, UPDATE, DELETE.
- No direct table privileges for `anon` on these four tables.
- Unintended `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` removed from
  `authenticated`.

Out of scope for Phase 1 (later phases): authentication UI, and all
shop/product/inventory/order/billing/complaint functionality and public catalogue
access.

## Seller Account Display Name — Future Work

The following are established product decisions to preserve for later
implementation (not built in Phase 2):

1. A seller account has its own **editable account-level display name**.
2. This name identifies the shared seller/account workspace.
3. It is **distinct** from the login identity and from every individual shop
   name.
4. One seller account can manage **unlimited independent shops**.
5. Each shop retains its **own name, public identity and URL**.
6. Changing the seller account display name must **not** rename shops or alter
   their public URLs.
7. The current `seller_accounts.name` value (`My Seller Account`) is an
   **automatically generated default**, not a final user-facing identity.
8. The editable display-name interface and associated account-settings
   functionality are **future implementation work**; do not implement them in
   Phase 2.

## Migration workflow

Migrations are applied with the Supabase CLI (never by manual production edits):

```bash
# One-time: link the repo to your Supabase project (requires the project ref + DB password)
supabase link --project-ref <your-project-ref>

# Apply all migrations to the linked (remote) project
supabase db push

# Or reset the local stack and re-apply every migration from scratch
supabase start
supabase db reset
```

To add a new migration:

```bash
supabase migration new <snake_case_description>
# edit the generated file, then
supabase db push
```

## Required environment variables

Frontend (`.env.local`, copy from `.env.example`):

- `VITE_SUPABASE_URL` — public project URL.
- `VITE_SUPABASE_ANON_KEY` — public anon/publishable key.

Use the **staging** project values for local development. Never commit
`.env.local` and never place a service-role key in frontend variables.

Server/CLI (never in frontend, never committed):

- Supabase access token (`supabase login`) for the CLI.
- Database password for `supabase link`.
- **Service-role key** — server-side only; must never appear in frontend env or Git.

## Security tests

`supabase/tests/rls_phase1.sql` is a DB-backed test covering:

- Authorized seller access to own account/shops.
- Cross-seller isolation (Seller B cannot read or write Seller A data).
- Ownership protection (a non-owner member cannot reassign `owner_profile_id`).
- Unauthenticated (`anon`) access is fully blocked (zero rows or no privilege).

It has been **executed and passed** in both staging and production (see
Deployment status). Run it against any stack with:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase1.sql
```

## Manual setup status

Completed for staging and production (see Deployment status). For any new
environment: create the Supabase project, `supabase login`,
`supabase link --project-ref <ref>`, `supabase db push`, run the RLS test script,
and set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `.env.local`.
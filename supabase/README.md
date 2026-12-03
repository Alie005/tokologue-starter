# Supabase workspace

This directory holds Supabase configuration and version-controlled database
migrations. The Phase 1 foundation migration lives in `migrations/` and the
prepared RLS tests live in `tests/`. See `docs/DATABASE.md` for the schema,
ownership model, RLS explanation and full workflow.

## Status

- No Supabase project is linked yet (no `config.toml`).
- Migrations are written and reviewed but **not applied** to any database.

## Setup (owner action required)

1. Create the Supabase project.
2. Install the Supabase CLI and run `supabase login`.
3. Link the repository: `supabase link --project-ref <your-project-ref>`.
4. Apply migrations: `supabase db push` (or `supabase start` + `supabase db reset` locally).
5. Run the RLS tests: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase1.sql`.

## Conventions

- Migration files: `YYYYMMDDHHMMSS_description.sql` (UTC timestamp).
- All schema changes go through migrations; no manual production edits.
- RLS is enabled on every table; no public/anon access in Phase 1.

Do not commit credentials or local Supabase temporary state. Do not add a service-role key to frontend environment variables.

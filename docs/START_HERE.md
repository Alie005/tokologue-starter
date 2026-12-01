# Start here — Tokologue development

## What this repository is

This is the initial working repository foundation. It contains a runnable React/TypeScript application, basic responsive seller-workspace UI, lint/typecheck/build scripts, Supabase client scaffolding and Kilo Code project rules.

It does **not** yet contain working authentication, shop creation, product management, order workflows, database schema or live Supabase integration.

## Recommended first actions

1. Install Node.js 20.19+ or 22.12+.
2. Run `npm install`.
3. Run `npm run dev` and confirm the starter screen opens.
4. Run `npm run check`.
5. Initialize Git and make the initial commit.
6. Create a private GitHub repository and push the initial commit.
7. Open the repository in VS Code and start Kilo Code.

## First Kilo Code task

Ask Kilo Code to:

> Inspect the repository and read `.kilocode/rules/project.md` and all three documents in `docs/`. Check the current project setup, run the available validation commands, identify any setup issues, and propose the smallest sensible Phase 0 task. Do not implement product features yet and do not overwrite existing files.

Once the setup is verified, proceed through `IMPLEMENTATION_PLAN.md` in small tasks.

## Project conventions

- Keep feature code under `src/features/<feature>/`.
- Keep shared reusable components under `src/components/`.
- Keep shared integrations and utilities under `src/lib/`.
- Keep database migrations under `supabase/migrations/`.
- Keep secrets in local environment files or approved secret stores, never in Git.
- Update documentation when a technical decision or product rule changes.

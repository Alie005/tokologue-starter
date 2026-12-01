# Tokologue — Kilo Code Project Instructions

## 1. Source of truth

Before substantial work, read:
- `docs/PRD.md`
- `docs/TECHNICAL_BLUEPRINT.md`
- `docs/IMPLEMENTATION_PLAN.md`

Follow these documents and the task's acceptance criteria. Do not invent product requirements.

## 2. Work incrementally

Work one clearly scoped task at a time:
1. Inspect the existing code and relevant documentation.
2. Explain the proposed approach briefly.
3. Implement the smallest complete solution.
4. Add or update tests.
5. Run relevant checks.
6. Report results and limitations.

Do not build entire phases in one operation. Do not overwrite or restructure existing work without inspecting it first.

## 3. Technology and architecture

Follow the approved stack: React, TypeScript, Vite, Tailwind CSS, Supabase PostgreSQL/Auth/Storage/Edge Functions, TanStack Query and Cloudflare Pages.

Use a modular monolith. Organize code by feature. Use strict TypeScript and avoid `any` without a documented reason. Avoid unnecessary dependencies and speculative abstractions.

## 4. Database and data integrity

- Make all schema changes through version-controlled migrations.
- Use constraints, foreign keys, indexes and transactions appropriately.
- Use UTC timestamps.
- Never use floating-point arithmetic for money.
- Preserve historical order snapshots.
- Keep inventory, order status, moderation and audit histories append-only; corrections are new events.
- Do not make undocumented manual production database changes.

## 5. Security

- RLS and server-side authorization are mandatory.
- Never expose service-role keys or secrets in frontend code or Git.
- Never rely on hidden UI controls as authorization.
- Prevent cross-seller access.
- Expose only customer-safe public catalogue information.
- Never expose unrestricted public access to order records.
- Guest tracking must use high-entropy tokens and server-side authorization.
- Validate inputs and rate-limit sensitive operations.

## 6. Critical business rules

- One seller account can manage unlimited shops.
- Shop creation does not automatically publish it.
- Shop lifecycle and subscription states are separate.
- Customers do not need accounts.
- Phone OTP verification is required before order submission.
- Tokologue does not process product payments or provide delivery services.
- Stock is deducted only when a seller accepts an order.
- Multi-item order acceptance is all-or-nothing.
- Critical order/inventory operations must be transactional and idempotent.
- Product edits must not rewrite historical order snapshots.
- Cancellation stock restoration must happen at most once.
- Customer tracking is private and limited to the relevant order.
- Do not add automated email, SMS or WhatsApp order/status notifications. OTP is separate and remains required.

## 7. Frontend quality

Build mobile-first, accessible, responsive interfaces. Include loading, empty, success and error states. Use existing design patterns. Do not present mock data or placeholder actions as working production functionality.

## 8. Testing

Add tests appropriate to each task, especially for RLS, authorization, order state transitions, inventory concurrency, idempotency and guest tracking.

Before completion, run applicable tests, typecheck, lint and production build. Never claim a check passed if it was not run. Do not remove or weaken tests just to obtain a passing result.

## 9. Ambiguity and scope

Check the approved documents first. Use conservative, reversible defaults for minor ambiguity. Ask only when uncertainty materially affects product behaviour, security, data integrity, cost or architecture.

Do not independently add customer accounts, payment processing, delivery integrations, automated order notifications, public reviews, seller team accounts, microservices or external search infrastructure to the initial release.

Document material technical decisions and keep project documentation updated.

## 10. Completion report

For every task report:
1. What was completed.
2. Important files changed.
3. Database migrations, if any.
4. Tests and checks run, with results.
5. Limitations or external configuration still needed.
6. Next logical task.

Never call a task complete merely because code was written. It must satisfy acceptance criteria and pass relevant checks.

## Operating principle

Prioritize correct business behaviour, data integrity, security and maintainability over superficial completeness or speed.

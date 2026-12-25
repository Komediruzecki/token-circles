# Documentation Index

**Start here if you are an agent or a new contributor: [AGENTS.md](../AGENTS.md)** — what ships
(the SolidJS frontend and the Cloudflare Worker), what no longer exists (the Express/SQLite server
that stood under `backend/`, and the Docker files that described it — all deleted), and the rules
that are not negotiable.

## Getting Started

- [README.md](../README.md) — Project overview, setup, features, API reference
- [CONTRIBUTING.md](../CONTRIBUTING.md) — Development setup, workflow, testing, PR guidelines
- [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) — Community standards
- [SECURITY.md](../SECURITY.md) — Vulnerability reporting and security features
- [AGENTS.md](../AGENTS.md) — Repository orientation: what ships, what is retired, migration and deploy rules
- [MCP Server and Account API](mcp-server.md) — Personal access tokens, the MCP tools, and importing statements over the API
- [Households](guides/households.md): sharing profiles with another sign-in account, step by step. The design and requirements are in [specs/households.md](specs/households.md)
- [Balance checks](guides/balance-checks.md): comparing the balance the app counts with your bank's, and what to do when they differ
- [ROADMAP.md](../ROADMAP.md) — Planned features and improvements
- [CHANGELOG.md](../CHANGELOG.md) — Version history and release notes
- [LICENSE](../LICENSE) — GNU AGPL-3.0

## Deploying

- [worker/README.md](../worker/README.md) — **Self-hosting**: your own Cloudflare Worker, D1 and R2. This is the only self-host path; the Docker/Express guides were deleted with the server they described (they are at tag `v5.9.3` if you still run an image built from it).
- [Deploy-Update Pipeline](deploy-update-pipeline.md) — How open tabs cross a release: service worker, version.json, reload bounds, manual verification
- [PWA Install Assets](pwa-install-assets.md) — The maskable icon and the install-dialog screenshots: what they are, why they fail silently, and how to regenerate them

## Testing

- [The time machine](time-machine.md): a new account's first week lived in minutes on a local stack, with its mails read from a local mailbox; what it moves, what it keeps, and what it cannot simulate

## Marketing

- [Marketing Screenshots](marketing-screenshots.md) — Re-shooting the product stills the landing sites bundle: seeding, profiles, and the traps that produce a plausible wrong image

## Design

- [DESIGN.md](../DESIGN.md): Visual design system (type, colour, orbit motif, Orbit rail, add button, motion, and data visualisation rules)
- [PRODUCT.md](../PRODUCT.md): Product voice, audience, and wording rules
- [Theme tokens](../frontend/src/styles/themes/README.md): The four themes (Dark, Dusk, Patina, Patina light), the tokens each one sets, contrast rules, materials, and how to add a theme
- [Mail art](design/mail-art/README.md): the engraved art at the top of the mails, its master and prompt, and why a file under `frontend/public/email/` is never overwritten

## Languages

- [Languages](languages.md): how to write a text, a number or a date so that it can be translated, and what checks it
- [The plan for them](plans/languages.md): English and Croatian, then more, on the web and in the native app, and the rule until then: English everywhere

## Croatian pay

- [Croatian pay rules](pay-rules.md): the numbers behind the gross to net calculator, their laws, and what to refresh every December

## Feature Specifications

Detailed EARS (Exactly As Required Specification) documents for all features:

### Across the app

| Module     | Spec                                       |
| ---------- | ------------------------------------------ |
| Households | [specs/households.md](specs/households.md) |

### Frontend

| Module            | Spec                                                                       |
| ----------------- | -------------------------------------------------------------------------- |
| Dashboard         | [specs/frontend/dashboard.md](specs/frontend/dashboard.md)                 |
| Onboarding        | [specs/frontend/onboarding.md](specs/frontend/onboarding.md)               |
| Transactions      | [specs/frontend/transactions.md](specs/frontend/transactions.md)           |
| Accounts          | [specs/frontend/accounts.md](specs/frontend/accounts.md)                   |
| Categories        | [specs/frontend/categories.md](specs/frontend/categories.md)               |
| Budgets           | [specs/frontend/budgets.md](specs/frontend/budgets.md)                     |
| Goals             | [specs/frontend/goals.md](specs/frontend/goals.md)                         |
| Loans             | [specs/frontend/loans.md](specs/frontend/loans.md)                         |
| Bills             | [specs/frontend/bills.md](specs/frontend/bills.md)                         |
| Retirement        | [specs/frontend/retirement.md](specs/frontend/retirement.md)               |
| Compound Interest | [specs/frontend/compound-interest.md](specs/frontend/compound-interest.md) |
| Emergency Fund    | [specs/frontend/emergency-fund.md](specs/frontend/emergency-fund.md)       |
| Analytics         | [specs/frontend/analytics.md](specs/frontend/analytics.md)                 |
| Import            | [specs/frontend/import.md](specs/frontend/import.md)                       |
| Settings          | [specs/frontend/settings.md](specs/frontend/settings.md)                   |
| Rent vs Buy       | [specs/frontend/rent-buy.md](specs/frontend/rent-buy.md)                   |
| Car Costs         | [specs/frontend/car-costs.md](specs/frontend/car-costs.md)                 |

### Backend

> These describe the **API contract** — the routes, their inputs and their guarantees. They were
> written against the retired Express implementation, so read them for _what the API does_, not
> for how it is built. The implementation is `worker/src/routes/`. See [AGENTS.md](../AGENTS.md).

| Module         | Spec                                                             |
| -------------- | ---------------------------------------------------------------- |
| Authentication | [specs/backend/auth.md](specs/backend/auth.md)                   |
| Profiles       | [specs/backend/profiles.md](specs/backend/profiles.md)           |
| Transactions   | [specs/backend/transactions.md](specs/backend/transactions.md)   |
| Accounts       | [specs/backend/accounts.md](specs/backend/accounts.md)           |
| Categories     | [specs/backend/categories.md](specs/backend/categories.md)       |
| Tags           | [specs/backend/tags.md](specs/backend/tags.md)                   |
| Budgets        | [specs/backend/budgets.md](specs/backend/budgets.md)             |
| Bills          | [specs/backend/bills.md](specs/backend/bills.md)                 |
| Loans          | [specs/backend/loans.md](specs/backend/loans.md)                 |
| Savings Goals  | [specs/backend/savings-goals.md](specs/backend/savings-goals.md) |
| Reports        | [specs/backend/reports.md](specs/backend/reports.md)             |
| Settings       | [specs/backend/settings.md](specs/backend/settings.md)           |
| Health         | [specs/backend/health.md](specs/backend/health.md)               |
| Analytics      | [specs/backend/analytics.md](specs/backend/analytics.md)         |
| Housing        | [specs/backend/housing.md](specs/backend/housing.md)             |
| Receipts       | [specs/backend/receipts.md](specs/backend/receipts.md)           |
| Recurring      | [specs/backend/recurring.md](specs/backend/recurring.md)         |
| Calculator     | [specs/backend/calculator.md](specs/backend/calculator.md)       |

See also: [specs/INDEX.md](specs/INDEX.md)

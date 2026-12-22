# Chakradhar CRM + HR

A complete CRM and HR system built for **Chakradhar Industries LLP** (Pune) — a
manufacturer and service provider for Indian Railways and metro networks
(aluminothermic welding, USFD testing, track lubricators, small track machines).

One employee record drives everything: CRM ownership, weld/USFD eligibility,
leave, attendance and sales incentives all stay in sync.

## Modules

**Sales**
- Enquiries & Leads — scoring, source tracking, follow-up reminders, convert to deal
- Deal Pipeline — drag-and-drop Kanban (Enquiry → Technical → Quotation → Negotiation → Won/Lost)
- Tenders — EMD tracking, countdowns, result recording
- Customers & Contacts — full account history across every module
- Quotations — GST invoicing engine (CGST/SGST vs IGST auto-detected), discount
  approvals above a configurable limit, revisions, one-click PDF
- Orders & Payments — dispatch, payment ledger, receivables ageing

**Operations**
- Products & Stock — catalogue with photos, stock and reorder alerts
- Production & QC — batches/portions with RDSO/RITES inspection before dispatch
- Weld Register — every AT joint traced to portion lot, welder and USFD result;
  welder scorecards; warranty dates tracked automatically
- Service Jobs — assignment checks leave and certificates live from HR before
  an engineer can be picked
- AMC Contracts — planned visits auto-create service jobs

**HR**
- Team — employee records linked to logins
- Attendance — check-in/out, weekly offs and holidays
- Leave — bal­ances, approvals (with overlap-conflict warnings)
- Expenses — claims with approval and payment flow
- Targets & Incentives — FY targets, achievement and incentive calculation
- Certifications — expiry tracking (USFD, welding, safety, …)

**Insights**
- Role-based dashboard, FY reports (sales, ageing, tender win-rate, lead sources,
  lost reasons), CSV exports for every register, full audit log

Plus: role-based permissions (7 roles), global search (Ctrl+K), notifications,
a public enquiry form for the website (`/enquiry`, embeddable), and an
integration API for external HR/payroll systems.

## Tech stack

| Layer | Tech |
| --- | --- |
| Web | React 19, Vite, Tailwind CSS 4, React Router, TanStack Query, Recharts |
| Server | Express 5, TypeScript, Zod validation |
| Database | SQLite (`node:sqlite`, FTS5 search) — zero-setup, single file |
| PDF | pdf-lib (quotation PDFs with embedded fonts) |

## Quick start

Requires Node.js 22+.

```bash
npm install
npm run dev
```

- Web: http://127.0.0.1:5173 (proxies `/api` to the server)
- API: http://127.0.0.1:4000

Development runs in **demo mode** by default: a fresh database is seeded with
fictional sample data and the sign-in page shows one-click demo logins for
every role (password `demo1234`).

## Production

```bash
cp .env.example .env   # set ADMIN_PASSWORD, DEMO_MODE=false, INTEGRATION_API_KEY, …
npm run build
npm start              # serves the API and the built web app on PORT
```

The first administrator is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD`
(if the password is empty, a one-time password is printed to the server log).
**Never run production with `DEMO_MODE=true`** — it enables demo logins and
seeds fictional data.

## Demo accounts (demo mode only)

| Role | Email |
| --- | --- |
| Administrator | admin@cdi.demo |
| Sales Manager | manager@cdi.demo |
| Sales Executive | sales@cdi.demo |
| Service / Welding Engineer | engineer@cdi.demo |
| Production & QC | qc@cdi.demo |
| Accounts | accounts@cdi.demo |
| HR Manager | hr@cdi.demo |

Password for all: `demo1234`.

## Scripts

```bash
npm run dev         # API (watch) + web together
npm run build       # build server and web
npm run start       # run the production build
npm run typecheck   # typecheck both workspaces
npm test            # server API tests
npm run seed        # (re)seed the database from the CLI — server workspace
```

## Environment

See [`.env.example`](.env.example) for the full list. Key settings:
`PORT`, `DB_FILE`, `DEMO_MODE`, `ADMIN_EMAIL` / `ADMIN_PASSWORD`,
`APP_TIMEZONE` (default `Asia/Kolkata`), `SESSION_HOURS`,
`INTEGRATION_API_KEY`, `FRAME_ANCESTORS` (who may embed the app/enquire form).

## Project structure

```
server/      Express API — routes (crm, sales, ops, hr, insights, admin,
             public, integrations), SQLite schema + demo seed, PDF/CSV helpers
web/         React SPA — pages mirror the modules above, shared components
             (lists, forms, drawers, charts), public enquiry form
scripts/     dev runner that starts API + web together
```

## Notes

- All amounts are stored in paise internally where precision matters and
  displayed in Indian formatting (₹, lakh/crore).
- Quotation numbers, order numbers, weld numbers etc. are generated server-side
  per financial year with the company document prefix from Settings.
- Every create/edit/delete/conversion is written to the audit log.

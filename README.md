# Manufacturing CRM + HR (white-label)

A complete CRM and HR system for small and mid-sized manufacturers: enquiries, deals,
quotations with GST, orders, production lots with QC, service jobs, AMC contracts and a
weld/NDT traceability register — with HR (employees, attendance, leave, expenses,
certificates, incentives) built into the same app, so one employee record drives CRM
ownership, field-job eligibility and payroll inputs.

**This product is white-label.** Nothing is branded for a specific company. The name,
logo, tagline and document numbering that appear in the app come from
*Settings → Company profile* (and a replaceable logo file), so the same build can be
renamed and resold to any manufacturer. The bundled sample data uses a fictional
company, “Demo Industries Pvt Ltd”.

## Stack

| Part | Technology |
| --- | --- |
| Web app | React 19 + Vite + Tailwind CSS 4, TanStack Query, Recharts, dnd-kit |
| Server | **Java 17**, zero third-party dependencies (JDK `HttpServer` only — router, JSON, CSV and the quotation PDF writer are all built in) |
| Build | Gradle wrapper (`backend/gradlew`) for the backend; npm/Vite for the frontend |
| Database | A single JSON file (`data/crm.json`) with atomic writes — copy the file to back up |
| Auth | PBKDF2 password hashing, bearer-token sessions, per-role module permissions, login rate limiting, full audit trail |

## Quick start (development)

Prereqs: Node 20.19+ and a JDK 17+ (the Gradle wrapper downloads Gradle itself).

```bash
npm install          # installs the web workspace
npm run dev          # starts the Java API (Gradle) + Vite together
```

Open http://localhost:5173. With `DEMO_MODE=true` (the default for `npm run dev`) a
fresh database is seeded with sample data and the sign-in page shows one-click demo
logins (password `demo1234` for every role):

- Administrator, Sales Manager, Sales Executive, Service Engineer,
  Production & QC, Accounts, HR Manager — plus two more sales executives.

## Production build

```bash
npm run build:frontend          # frontend/dist
cd backend && ./gradlew build     # backend/build/libs/manufacturing-crm-1.0.0.jar
DEMO_MODE=false ADMIN_PASSWORD=... java -jar backend/build/libs/manufacturing-crm-1.0.0.jar
```

The Java server serves the API **and** the built web app from one port (4000 by
default), so deployment is a single process. Put it behind your reverse proxy /
TLS terminator of choice.

## Configuration

All settings come from environment variables (see `.env.example`). Highlights:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` / `HOST` | `4000` / `0.0.0.0` | Listen address |
| `DB_FILE` | `data/crm.json` | Database file path |
| `DEMO_MODE` | `false` | Seed fictional demo data + demo logins (**never in production**) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@yourcompany.local` / generated | First administrator, created on first run |
| `INTEGRATION_API_KEY` | empty = disabled | Enables the machine-to-machine HR/payroll API (`x-api-key` header) |
| `APP_TIMEZONE` | `Asia/Kolkata` | “Today”, attendance times, due-date logic |
| `SESSION_HOURS` | `12` | Login session length |
| `FRAME_ANCESTORS` | `'self'` | CSP `frame-ancestors` (allow embedding the enquiry form on your website) |
| `WEB_DIST` | `frontend/dist` | Built frontend location (when run from the repo) |

Company identity (name, tagline, address, GSTIN, bank details, quotation terms and the
document-number prefix such as `CO/QT/2026-27/0001`) is managed in the app under
**Settings → Company profile** — that is the white-labelling dial. Swap
`frontend/public/brand/mark.svg`, `frontend/public/favicon.svg` and the PWA icons in
`frontend/public/brand/` for your customer's logo, and adjust the brand colour tokens in
`frontend/src/index.css` to re-skin the whole UI.

## Roles & permissions

Seven roles (Administrator, Sales Manager, Sales Executive, Service Engineer,
Production & QC, Accounts, HR Manager) with per-module read/create/update/delete and
approve/pay rights. Sales and service roles only see and edit their own records;
managers approve discounts, leave and expenses; accounts marks expense claims paid.
Every write lands in the audit trail (Settings → Audit log).

## Integrations

With `INTEGRATION_API_KEY` set, external HR/payroll tools (greytHR, Keka, Zoho People,
an in-house tool…) can sync with the CRM over `/api/integrations/*`:

- `GET / PUT /api/integrations/hr/employees` — employee sync by `emp_code`
  (marking someone inactive disables their login immediately)
- `POST /api/integrations/hr/leaves` — approved-leave sync
- `GET /api/integrations/hr/payroll?fy=2026-27` — sales achievement, incentives and
  approved expenses for payroll

## Project structure

```
frontend/            React + Vite frontend (src/pages, src/components, src/lib)
backend/
  build.gradle       Gradle build (application plugin, zero dependencies)
  gradlew            Gradle wrapper
  src/main/java/com/crm/server/   Java server (router, store, routes, PDF/CSV writers)
  src/main/resources/demo-seed.json   fictional demo dataset
scripts/dev.mjs      `npm run dev` — Gradle API + Vite together
```

## Notes

- The database is a single JSON file written atomically on every change set. It is
  ideal for a single-plant deployment; back it up by copying the file.
- Quotation PDFs and CSV exports are generated by the server itself — no external
  services, fonts or templates to install.
- Demo data is entirely fictional (people, companies, documents).

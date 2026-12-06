# Deploying to Vercel

The app is a static Vite SPA plus **one** Vercel serverless function at
`api/index.ts` that talks to Neon Postgres. `server/router.ts` dispatches
requests to the existing handlers in `server/`.

## 1. Connect the database

In the Vercel project: **Storage → Create Database → Neon**, or use the Neon
integration from the Marketplace. Connecting it injects the connection string
into the project automatically.

The API accepts any of these names, so the default integration works as-is:

```
DATABASE_URL · POSTGRES_URL · NEON_DATABASE_URL · DATABASE_URL_UNPOOLED · POSTGRES_PRISMA_URL
```

If you set it by hand, add `DATABASE_URL` under **Settings → Environment
Variables** and redeploy.

## 2. Deploy

Import the repo into Vercel — `vercel.json` already sets:

- Framework: **Vite**
- Build command: `npm run build`
- Output directory: `dist`

Or from the CLI:

```bash
npm i -g vercel
vercel --prod
```

## 3. Tables are created automatically

There is no migration step. The first request to any `/api` route runs
`CREATE TABLE IF NOT EXISTS` for `users`, `sessions`, `shipments` and `holds`, plus shared `auth_rate_limits` counters.
Schema source of truth: `server/_db.ts`.

To inspect or reset it, run those statements in the Neon SQL editor.

## 4. Administrator setup and password rotation

**There are no built-in administrator credentials.** For a fresh database, set
both of these server-only environment variables before the first API request:

```
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=<a unique password of 12–128 characters>
```

Use Vercel's encrypted/sensitive variables. Never prefix these with `VITE_` or
commit their values. Bootstrap only inserts an account when its email is absent;
it never resets passwords or promotes an existing customer. Public registration
always creates a customer, including when there are no administrators.

Sign in at `/#/login`, then open `/#/admin/dashboard`.

### Existing deployments using the former default account

Deploying this update **does not change or disable existing accounts**. Once the
update is live:

1. Sign in with your existing credentials.
2. Open `/#/account` → **Account Security**.
3. Enter your current password and a unique new password (12–128 characters).
4. All sessions for the account, including the current one, are revoked atomically.
   Sign in again with the new password.
5. Remove `ADMIN_PASSWORD` from deployment environments after successful setup.
   Leave it unset to prevent automatic re-creation of a deleted bootstrap account.

Changing `ADMIN_PASSWORD` alone does not rotate an existing account. Do not delete
the administrator row as a rotation method: that deletes its sessions and can
break access. Lost-password recovery and two-factor authentication are not yet
implemented; the Account Security form requires a signed-in session and the
current password.

### Login protection

Login and password-change requests are limited to **10 attempts per account per
15-minute fixed window**, with **60 attempts per source IP** for each operation.
Registration uses the same limits in its own scope. All attempts count, including
successful ones. A rejected request returns HTTP 429 and `Retry-After` in seconds.
Counters live in Postgres, so they work across serverless instances. Expired keys
are cleaned on cold initialization; active keys reset after expiry. Keys contain
SHA-256 digests instead of raw emails/IPs (these are not anonymization).

### Database compatibility check

This backend uses Neon's HTTP driver, not Supabase Auth or Supabase's database
client. The connection URL must point to **Neon Postgres**. A generic Postgres or
Supabase URL is not a drop-in replacement: migrate the backend driver first if
you change providers. Do not point this driver at a Supabase project simply
because both providers run Postgres.

After deployment, request `/api/auth/session`. An HTTP 200 with `{"user":null}`
when signed out verifies API/database initialization (including schema creation).
Then verify sign-in and a known stored tracking number. Environment-variable
names alone do not prove live connectivity. Use a separate database for previews
so tests cannot mutate production data.

## Local development

`npm run dev` serves only the Vite app — `/api` routes will 404. Use:

```bash
npx vercel dev        # app + API function on one port
```

with a `.env.local` containing `DATABASE_URL` (see `.env.example`).

## Routing

The app uses `HashRouter`, so every URL is `/#/...` and no rewrite is needed.
`vercel.json` deliberately has **no** catch-all rewrite: a `/(.*)` → `/index.html`
rule would shadow the `/api` function.

## Security notes

- Passwords are hashed with scrypt (`node:crypto`), never stored in plain text.
- Sessions are opaque 32-byte tokens in an **HttpOnly, SameSite=Lax** cookie,
  stored in the `sessions` table and checked on every request.
- Admin endpoints call `requireAdmin` server-side, so the UI gate is not the
  only protection.
- Set `NODE_ENV=production` (Vercel does this) so session cookies get `Secure`.

## Public tracking

Only shipments recorded in this application's database resolve publicly. Unknown
numbers return HTTP 404 and a clear not-found message, both on the home-page
tracker and `/#/track`. Database/network errors stay errors; they never become
simulated scans. Shipments without a recorded ETA display “Delivery estimate not
available.” This is not an integration with the official USPS tracking API.

Sample number tables illustrate formats only; they are not live shipments.
Other service flows (including notification signup and lost-password recovery)
still need real backend integrations before they can be offered as live services.

## Admin sample shipment generator

In `/#/admin/dashboard` → **Create a Shipment**, select a service and click
**Generate full details**. It populates sender/recipient names, companies,
fictional street addresses with matched city/state/ZIP tuples, package weight,
and a service-compatible tracking number. Existing price/ETA previews recalculate.
First-Class samples stay within the form's 0.8 lb limit.

Generating is local and does not save or purchase anything. Replacing entered
details requires confirmation. Review/edit the form, then choose **Create
Shipment** explicitly to save. Names and companies carry a `TEST` marker that is
stored with the record. Saved samples become findable on the site's tracker;
they are not real carrier shipments, verified addresses, or postage labels.
Only fields supported by the existing form are generated; dimensions, contents,
and declared value are not currently stored by this form.

## Hold reasons and customer tracking messages

Open **Admin → Holds & Stops**, enter a stored shipment's tracking number, choose
**Hold**, and select a category/reason. The shared catalog includes 32 preset
reasons. Select **Other → Custom reason** to enter your own reason (up to 120
characters). An optional **Message shown on tracking** supports up to 2000
characters and line breaks. The live preview shows the text before saving.
Custom reasons belong to that hold; they do not modify the shared catalog.

Both public tracking views show active holds with the reason, public message,
next steps, and held date; the timeline also includes the notice. Releasing the
hold removes it from the next lookup. Only administrators can list/create/release
holds, and a shipment must exist before a hold can be added. Staff identifiers
and private release notes are excluded from the public hold response. Treat the
message as public: anyone with the tracking number can read it. Do not include
private information, payment credentials, or unsupported carrier claims.

The `custom_reason` column is added automatically and idempotently on first API
use after deployment. Existing reasons and notes remain intact. This changes
only records in this application; it does not place a hold with a real carrier.

## Shipment editing, TEST records, and the audit log

- **Admin → Shipment History → Edit shipment** corrects both addresses, weight,
  and the optional delivery date. Tracking number, service, status, original
  price, and TEST classification are not changed by this editor. Changing weight
  does not purchase additional postage or recalculate the original price.
- Edits include a revision check. If another request changes the shipment, the
  editor reports a conflict instead of silently overwriting it. Refresh the
  dashboard and reopen the editor to load the current revision.
- Generated samples persist `is_test=true`. Editing their names cannot remove
  the flag. History defaults to **Business only**, with **TEST only** and **All
  shipments** filters. Receipts, printable sample labels, and history display
  test markings; CSV exports include the classification and honor the filter.
- Summary counts, total spend, delivered/moving counts, active business-hold
  counts, and service distribution exclude TEST shipments. A one-time-effective
  idempotent migration classifies older samples only when both sender/recipient
  names and companies match the previous generator's explicit TEST markers.
  Unmarked older samples cannot be identified reliably and are not inferred.
- **Admin Activity Log** shows actor email, action, tracking number, date/time,
  and recorded details. Filter by an exact tracking number or load older pages
  (50 events each). It records shipment creation, detail edits (before/after),
  status updates, deletion, hold placement, and hold release.
- Each mutation and its audit insert are one atomic SQL statement: if logging
  fails, the corresponding change is rolled back. Deleted shipments retain
  their history. Earlier actions are not reconstructed retroactively.
- The log and full shipment directory are administrator-only. Edit snapshots
  contain addresses and must be treated as personal data. There is no log-delete
  API; database owners still control retention and backups. This is an application
  audit trail, not tamper-proof storage against database administrators.

The `is_test`, `revision`, and `admin_activity` schema changes run automatically
on first API use after deployment. No live database migration is performed while
running local tests.

## Validation

```bash
npm ci
npm test               # isolated Postgres-compatible database; no live writes
npm run typecheck
npm run check:links
npm run build
```

## Hobby-plan function packaging

Vercel Hobby permits at most 12 functions per deployment. Previously there were
13 endpoint files under `api/`. The app now deploys a single function,
`api/index.ts`, which imports `server/router.ts`. The existing URLs, methods,
query parameters, cookies, authentication checks, and response shapes stay the
same. Dynamic shipment, hold and tracking identifiers are extracted from the
URL path; query parameters cannot override them.

Keep **all implementation files and helpers in `server/`**, not in `api/`.
Adding a new endpoint means adding a handler in `server/` and registering its
route in `server/router.ts`, not creating another function. The build runs
`npm run check:functions` and fails if `api/` contains anything except the single
entry point. Do not add a catch-all SPA rewrite: HashRouter does not need one.
An explicit `/api/:path*` → `/api` rewrite sends every API URL to that function
while preserving the original request pathname for dispatch. The packaging
guard also requires this rewrite; a dynamic-looking filename alone is not
sufficient for nested URLs in this Vite deployment. No database credentials
belong in browser code. Neon provides `DATABASE_URL` to the server function.
The router handles API subpaths; `/api` itself is not a service
endpoint.

## Note for maintainers

`package.json` sets `"type": "module"`. Relative imports in `api/` and `server/`
must carry an explicit `.js` extension so Vercel's native ES module output can
resolve them, even though source files use `.ts`:

```ts
import { query } from "./_db.js"; // resolves to _db.ts at build time
```

`api/` and `server/` are included in `tsconfig.json`. Run the full test suite,
`npm run typecheck`, `npm run check:links`, and `npm run build` before deployment.

## Shipment countries (US, Canada, United Kingdom)

The create-shipment form and shipment editor support independent sender and
recipient countries: `US`, `CA`, and `GB` (displayed as United Kingdom). USA can
be the origin for Canadian or UK delivery; reverse routes can also be recorded.
Addresses retain the existing JSONB shape with an optional `country` field, so
no database migration is needed. Missing country on legacy records means US.
Canada requires a province/territory code and Canadian postal code. UK county is
optional and UK postcode formats are accepted. US ZIP and ZIP+4 are supported.
Postcodes are normalized to uppercase and standard spacing by the forms.
Country-aware validation also runs server-side for creation and editing.

Street-address suggestions support all three selected countries. US ZIP
city/state lookup and Post Office autofill remain US-only. Sample details follow both selected countries and remain
permanently classified as TEST. History, CSV, print summaries and public tracking
locations include the country when present. Audited address edits include country.

The domestic rate calculator only applies when both endpoints are US. Other
routes require an administrator-entered, carrier-confirmed charge in USD and
allow an optional carrier-confirmed delivery date. An omitted date remains pending,
not a domestic transit promise. Country changes in the editor clear the old date;
prices/services remain unchanged by editing, so review them with the carrier.
This is shipment record support, not international postage purchasing, customs
processing, live carrier rates, or a guarantee of carrier service availability.


## International address autocomplete

`/api/address/suggest` accepts `country=US|CA|GB` for both text searches (`q`)
and Google detail resolution (`placeId`); omitted country defaults to US for
legacy clients. Both create and edit forms pass their independently selected
sender/recipient countries. Picking a result fills the street, city, province
or county, and postal code where the provider supplies them. Incomplete results
must be reviewed and completed manually; country-format validation still applies.
Autocomplete is not carrier deliverability verification.

If `GOOGLE_MAPS_API_KEY` is configured on the server, Google Places (New) handles
suggestions and selection details. Enable Places API (New) and billing in the
Google project. The key is never included in browser code or API responses.
Without the key, Photon uses OpenStreetMap data for country-filtered type-ahead
search. Public Nominatim is no longer used for autocomplete. Photon is a public,
best-effort service, not an SLA-backed or exhaustive address database; use a
managed Google key or a separately provisioned service for high-volume production.

Search starts after four characters and is debounced. Provider requests time out
after five seconds. The UI ignores stale lookups/selections after a country or
address change, filters cross-country results, and retains manual entry on empty
results or provider failures. Street queries and selected place IDs are sent to
the configured lookup provider; recipient names and other shipment data are not.
No address query text is logged by the proxy. Provider attribution is shown when
suggestions are displayed. No extra Vercel function or database migration is needed.

Provider integrations are covered using mocked responses for both providers,
including Canadian province codes and UK postal towns/counties. Live upstream
coverage and credentials must be verified in the deployment environment.

## Public shipment lookup transport

Browsers use `GET /api/delivery/:tracking` for shipment lookup. It invokes the
same database-backed handler as the legacy `/api/track/:tracking` alias, which
remains supported for older clients. Both paths are public read-only endpoints;
tracking IDs come from the path, not query overrides. No new function is added.
The distinct delivery URL avoids confusing parcel lookup with analytics paths
in browser/network filters; it is not an alternate analytics collection route.

The client bypasses cached lookup responses and retries at most once after a
network interruption, timeout or transient 502/503/504 response. Each attempt
has a ten-second timeout. Not-found/permission errors are not retried. Writes
(including shipment creation) are never retried by this logic. Persistent errors
are surfaced rather than falling back to local sample data or invented scans.

A browser fetch rejection alone does not identify a root cause: offline access,
a content blocker, a proxy, or a failed TLS connection can all cause it. If the
problem persists after deploying, capture the affected tracking URL, browser,
and failed request status/error from the browser Network panel. Never send
session cookies, database URLs, passwords or authorization headers.

## Delivery address during holds

Public tracking results include a separate **Delivery address** panel on the
tracking page and home-page tracker. It uses only the shipment's recorded street,
city, state/province/county, postal code and country. Recipient names, company
names and staff metadata are not added to this panel. The destination is visible
to anyone who can look up the tracking number, including during a hold or stop.

A hold changes the status, delay notice and timeline, not the destination address.
The panel explicitly distinguishes the destination from the parcel's current
location. Releasing a hold retains the same address on the next lookup. Missing
address data is never fabricated. This is presentation-only: no shipment or hold
records, address values, or database configuration are changed.

# Deployment Guide

LaxaLab supports three deployment targets:

1. **Render Blueprint** (`render.yaml`) — deploys the APIs, database, cache, and
   (optionally) both frontends.
2. **Cloudflare Workers** (`frontend/wrangler.*.jsonc`) — deploys the learner
   and admin Next.js frontends separately; the APIs can remain on Render.
3. **Railway (managed)** — no servers to run or patch.
4. **Self-hosted Docker Compose** (`docker-compose.prod.yml`) — Cloudflare
   Tunnel with no public application ports, nginx in front of the Next.js
   frontend and NestJS backend.

Pick one per environment. Use `.env.production.example` for the self-hosted target and the service-specific
checklists below for managed deployments.

## Cloudflare Workers: frontend deployment

The Next.js frontend uses dynamic routes, cookies, and middleware, so deploy it
to **Cloudflare Workers with `@opennextjs/cloudflare`**, not as a static Pages
site. Two independent Workers are available as an optional deployment target:

- `laxalab-student` serves the student and instructor platform.
- `laxalab-admin` can serve the admin console when explicitly deployed as a
  Worker; production admin traffic currently goes to the self-hosted VPS through
  Cloudflare Tunnel.

The APIs, PostgreSQL, Redis, and uploaded files remain on their existing
providers for this deployment target. Each Worker uses the repository root with
`frontend/` as its root directory, Node.js compatibility, and its own Wrangler
config (`wrangler.learner.jsonc` or `wrangler.admin.jsonc`). Cloudflare builds
need Node.js 22.12 or newer for the Wrangler CLI.

### Connect and deploy

1. Push the Cloudflare deployment files and frontend dependency lockfile to a
   GitHub branch Cloudflare can access. Connect GitHub in Cloudflare Workers.
2. Create two Workers from the same repository. For each, set the root
   directory to `frontend` and set the build command to `npm ci` followed by
   the matching `npm run cf:build:learner` or `npm run cf:build:admin`
   command. Set the deploy command to `npm run cf:deploy:learner` or
   `npm run cf:deploy:admin`, respectively.
3. In each Worker build's environment variables, set
   `NEXT_PUBLIC_APP_MODE` (`learner` or `admin`), `NEXT_PUBLIC_API_URL` to
   that surface's public Render API URL, and `NEXT_PUBLIC_SITE_URL` to its
   final HTTPS domain. These `NEXT_PUBLIC_*` values are baked into the app at
   build time; set them separately for both Workers and rebuild after changing
   them. `wrangler.*.jsonc` also declares the corresponding public runtime
   values and surface mode.
4. Deploy a Worker to a preview or a dedicated staging hostname before
   considering a production custom domain. Do not attach
   `admin.laxacyber.com` to either admin Worker: that production hostname is
   served by the VPS through the `laxalab-vps` tunnel, and the admin Wrangler
   configs intentionally define no routes for it. Keep the admin frontend's
   `noindex` metadata and protect the production admin surface with
   Cloudflare Access or another authenticated access layer.
5. Add each final frontend origin to `CORS_ORIGINS` on its matching Render API
   service if it is not already allowed. Test login, locale routing, dashboard
   navigation, uploads, and API calls on each deployment target.

For a local command-line deployment instead of Git integration, run
`npx wrangler login` from `frontend/`, then build and deploy each Worker using
the matching `cf:build:*` and `cf:deploy:*` scripts. Build-time variables must
be set in the shell before each build. Do not copy Render API secrets into
Cloudflare: the browser frontends only need the public API URLs; private
integration secrets remain on the API services.

### Automatic VPS production deployment

The GitHub Actions workflow `.github/workflows/deploy-production.yml` deploys
application changes pushed to `render-deploy` to the VPS only. It tests the
backend and frontend, builds and caches versioned Docker images for both APIs
and both frontends, then updates the running Docker Compose release. Each
service is health-checked; if a check fails, all four application services are
restored to their previous images. PostgreSQL, Redis, uploads, Nginx, and the
Cloudflare Tunnel are not replaced by this workflow.

The VPS deployment script targets the existing release at
`/home/laxalab/vps-release-20261221-1503` and its `backend`, `backend-admin`,
`frontend-learner`, and `frontend-admin` Compose services. Keep that release
and service layout in sync if the VPS is migrated to a different Compose
project.

The WhatsApp bridge runs only in `backend-admin`. Keep
`WHATSAPP_DATA_DIR` on the persistent uploads volume at
`/usr/src/app/uploads/private/whatsapp`; do not point it at `/tmp`, because
the device credentials and message history must survive container recreation.

Configure these values once under **GitHub → Settings → Secrets and variables
→ Actions → New repository secret**; never put them in the repository or chat:

| Secret | Purpose |
|---|---|
| `VPS_HOST` | VPS hostname or IP address. |
| `VPS_USER` | SSH deployment account with Docker Compose access. |
| `VPS_SSH_PRIVATE_KEY` | Dedicated Ed25519 key for GitHub Actions. |
| `VPS_KNOWN_HOSTS` | Verified SSH host-key line for the VPS. Obtain it from the provider console; do not trust an unverified `ssh-keyscan` result. |
| `GHCR_READ_TOKEN` | Optional GitHub token with read-only `read:packages` access when images are private; public GHCR images are pulled anonymously. |

`VPS_PORT` is optional and defaults to `22`. Also allow the repository's
`GITHUB_TOKEN` to publish packages (Actions job permission `packages: write`).
Generate a dedicated SSH key pair locally (`ssh-keygen -t ed25519`), add only
its public key to the deployment user's `authorized_keys` using the VPS
provider console if necessary, and save the private key as
`VPS_SSH_PRIVATE_KEY`. The deployment user must be allowed to run Docker
Compose without an interactive password.
After adding the secrets, push a code change to `render-deploy` or start
**Actions → Production deployment → Run workflow** on that branch. Each run
shows separate checks and deploy results; failed checks stop production
deployment. Local uncommitted edits are not deployed until they are committed
and pushed to this branch.

## Target 1: Render (free evaluation)

The root [render.yaml](./render.yaml) Blueprint describes six resources:

- `laxalab-web-learner` and `laxalab-web-admin`: separate web origins.
- `laxalab-api-public` and `laxalab-api-admin`: separate APIs. The public API
  refuses admin-audience tokens; the admin API accepts only admin sessions.
- `laxalab-postgres`: one shared PostgreSQL database.
- `laxalab-redis`: a private shared cache and rate-limit store used by both APIs.

Both APIs use the same Cloudflare R2 bucket for uploads, so avatars, course
media, chat attachments, assignments, receipts, and CVs remain available across
the two API origins. Private receipts and CVs are still served only by their
authenticated download routes; R2 itself is not exposed as a public bucket.

SCORM 1.2 course packages use this same shared R2 bucket and remain private.
Both APIs must have the same `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`,
and `R2_SECRET_ACCESS_KEY`. Instructors upload a ZIP containing
`imsmanifest.xml` from the batch lesson editor; uploads are checked for a
SCORM 1.2 SCO, unsafe paths, and archive expansion limits. Students need an
approved enrollment in that batch. The API serves each package file through a
short-lived launch session and stores SCORM runtime state in PostgreSQL.
Deploy the SCORM Prisma migration to the shared database before enabling the
new API version. Do not expose the R2 bucket or the `uploads/private/scorm`
prefix publicly.

The frontend build commands copy `.next/static` and `public` into the standalone
server output so the production server can serve its JavaScript, CSS, and public
assets after deployment. The start command binds the server to `0.0.0.0` so
Render's proxy can reach the process inside its container.

### Google Analytics 4

The learner frontend supports GA4 page views and key funnel events. Set
`NEXT_PUBLIC_GA4_ID` to the property's `G-...` Measurement ID on the
`laxalab-web-learner` Render service, then redeploy; Next.js embeds this public
configuration during the build. GA4 loads only after a visitor grants analytics
consent. Page views, sign-up, login, course views, enrollment checkout attempts,
and contact leads are sent without personal identifiers. Public-page button and
link clicks are grouped by their visible label; dashboard clicks are excluded.
Configure Enhanced Measurement in GA4 for automatic scroll and outbound-click events. Enrollment
applications awaiting manual payment approval are not reported as completed
purchases.

### Re-creating the Blueprint in another Render workspace

1. Create a Cloudflare R2 bucket and an API token with read/write access to that
   bucket. Record the S3 endpoint (`https://<account-id>.r2.cloudflarestorage.com`),
   bucket name, access key ID, and secret access key. Do not commit these values.
2. Confirm that your Render workspace has no other free PostgreSQL database or
   Key Value instance; Render limits each workspace to one active free instance
   of each type.
3. Push this repository, including `render.yaml`, to GitHub. The existing
   Render Blueprint is linked to `MMMHH5/ss22`, branch `render-deploy`.
4. In the new Render workspace, choose **New → Blueprint**, connect
   `MMMHH5/ss22`, and select `render-deploy` (or the branch containing this
   file). Review the six resources before applying the Blueprint. Enter the R2
   endpoint, bucket, access key ID, and secret access key for both API services
   (use the same bucket and token). Also supply the Google OAuth credentials
   and any optional Sentry and frontend analytics values you use. Render
   generates a separate JWT secret for each API; never copy JWT secrets between
   environments.
5. After the deploy completes, test both frontend URLs and each API's
   `/health` endpoint. Check the API logs for successful database migrations.

### Deployment handoff: what to save before moving

The repository saves the application code, dependency lockfiles, Prisma
migrations, Docker configuration, and the Render service topology in
`render.yaml`. The current Render Blueprint is `laxalab-platforms`
(`exs-dbisko6tlv9c73bk6rig`), linked to `MMMHH5/ss22` on `render-deploy`.
Its resources are the four web services listed above, `laxalab-postgres`, and
`laxalab-redis`. These identifiers describe the current workspace only; a new
workspace creates its own resources and URLs.

The Blueprint is **not** a backup. It does not contain secret values, database
records, or files stored in R2. Before access to the old workspace is lost:

1. In your password manager or encrypted vault, create a record named
   `LaxaLab — Render deployment — <environment>` (for example,
   `LaxaLab — Render deployment — production`). Use this guide as the
   non-secret reference for that record. Save the current values of secret
   environment variables in the vault, not in this repository. Render's
   `sync: false` entries are prompts for values and do not save those values
   in this repository. Do not copy
   `.env`, `.env.production`, `.seed-creds`, passwords, tokens, or connection
   strings into Git, this guide, or chat. If an old secret is unavailable,
   rotate/create a replacement with its provider.
2. Record the domains and DNS provider/account, Google OAuth client and its
   authorized callback URL, Stripe webhook configuration, email provider,
   Cloudflare account/bucket and API token, and any Sentry/GA4 project IDs.
   Keep credentials and recovery codes in the vault, not in this checklist.
3. If preserving live data, make and verify a PostgreSQL backup and copy all
   objects from the old R2 bucket to the new bucket, retaining each object's
   exact key (including `uploads/...`). A new Blueprint creates an empty
   database and bucket settings alone do not copy files. Redis contains
   disposable cache/rate-limit data and does not need migration.
4. Plan a maintenance window for a live move: stop writes to the old app,
   take the final database backup, restore it to the new database, copy/check
   R2 objects, and validate the new services before changing DNS or directing
   users to them. Do not point production traffic at an empty database or
   incomplete file store.

#### Render environment-variable checklist

Set these in Render's environment settings, not in committed files. Resource
references and generated values are already described in `render.yaml`.

| Service | Variables to set or review |
|---|---|
| `laxalab-api-public` | Required integrations: `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. Google sign-in: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`. Set `FRONTEND_URL` and `CORS_ORIGINS` to the new learner site origins. If enabled: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`; `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`; `ADMIN_EMAIL`; `SENTRY_DSN`, `SENTRY_TRACES_SAMPLE_RATE`. |
| `laxalab-api-admin` | Required integrations: the same four R2 values. Set `FRONTEND_URL` and `CORS_ORIGINS` to the new admin site origin. If enabled: SMTP values above, `ADMIN_EMAIL`, `SENTRY_DSN`, `SENTRY_TRACES_SAMPLE_RATE`. Set `OPERATIONS_KEY` only for initial operations-password setup; remove it after setting the password in the app. |
| `laxalab-web-learner` | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_MODE=learner`. Optional: `NEXT_PUBLIC_GA4_ID`, `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`. |
| `laxalab-web-admin` | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_MODE=admin`. Optional: `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`. |

Both APIs must use the **same** R2 bucket and credentials, PostgreSQL database,
and Redis resource. Keep the two API `JWT_SECRET` values unique; Render
generates them. `DATABASE_URL` and `REDIS_URL` are supplied by the Blueprint
resource references. Add secrets only to the service(s) that need them.
`NEXT_PUBLIC_*` settings are embedded at frontend build time, so changing a
frontend URL or public monitoring/analytics ID requires rebuilding and
redeploying that frontend.

When service URLs or custom domains change, update the frontend API/site URLs,
the matching API `FRONTEND_URL` and `CORS_ORIGINS`, Google OAuth's authorized
redirect URI (`GOOGLE_CALLBACK_URL`), and the DNS/custom-domain settings.
Register Stripe's webhook endpoint at
`https://<new-public-api-host>/webhooks/stripe` and save its newly issued
signing secret as `STRIPE_WEBHOOK_SECRET`. Verify each integration at its
provider; changing a URL in Render alone does not update OAuth, Stripe, or DNS.

#### Move verification

- Confirm all four web services and both APIs are healthy; test `/health` on
  each API and load both frontend sites.
- Sign in with an admin account, verify two-factor setup, and test a learner
  flow. The Blueprint does not copy user accounts or provision an admin.
- Check API logs for completed database migrations and verify email, Google
  sign-in, payments/webhooks, and file upload/download if those integrations
  are enabled.
- Verify representative database records and R2 files before switching traffic.

### Automated learning notifications

The API runs a daily reminder job at 08:00 `Asia/Riyadh` and catches up student
reminders when an API instance starts. It creates in-app notifications for
approved students with tasks due or live sessions scheduled within the next
24 hours, and sends instructors a daily count of ungraded submissions and
absences recorded during the previous 24 hours. Notifications are deduplicated
in PostgreSQL, so running the job on both API services does not send duplicate
reminders. Students can turn task and session reminders off, and instructors can
turn the daily follow-up summary off, from the notifications page. New accounts
and users without saved preferences receive all applicable reminder types. No
email is sent by this job.

The Blueprint uses absolute public `onrender.com` URLs for frontend API
requests and site metadata. The learner API also allows
`https://laxalab.com` and `https://www.laxalab.com` in CORS. The admin API
allows the canonical `https://admin.laxacyber.com` and the old admin hostname
during migration. The admin frontend's public site URL and admin API URL are
configured separately. Do not assign the same hostname to Render if a
Cloudflare Tunnel or Worker route is serving it.
Do not replace browser-facing API URLs with Render's short internal service
hostnames. If you use another custom frontend domain, add its exact origin to
`CORS_ORIGINS` on the corresponding API and update
`NEXT_PUBLIC_SITE_URL` / `NEXT_PUBLIC_API_URL` on each frontend and
`FRONTEND_URL` on its matching API, then redeploy the frontends (Next.js embeds
`NEXT_PUBLIC_*` values during build). Configure any Google OAuth callback and
Stripe webhook URLs to the deployed service URLs as well.

### Error monitoring with Sentry

The backend and Next.js frontend support Sentry error reporting and sampled
performance tracing. Create Sentry projects for the backend and frontend, then
set `SENTRY_DSN` on both API services and `NEXT_PUBLIC_SENTRY_DSN` on both web
services. The public frontend DSN is designed to be included in the browser;
keep the backend DSN server-side. The SDKs stay disabled when their DSN is
unset.

Tracing defaults to 5% of transactions and can be adjusted with
`SENTRY_TRACES_SAMPLE_RATE` on the APIs and
`NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` on the web services. Request bodies,
cookies, headers, query strings, database parameters, and user identity are
excluded from Sentry events; session replay is not enabled.

For readable frontend stack traces, optionally set `SENTRY_AUTH_TOKEN`,
`SENTRY_ORG`, and `SENTRY_PROJECT` on both web services. These enable source-map
upload during the frontend build. Keep the auth token secret. Adding or changing
the public frontend DSN requires a frontend rebuild because Next.js embeds
`NEXT_PUBLIC_*` variables during build.

### Free-plan limitations

This Blueprint intentionally selects free plans because it is an evaluation
setup, not a production recommendation:

- Free web services sleep after 15 minutes without traffic and can take about a
  minute to wake. They have ephemeral disks; this project uses R2 for uploads
  so files do not depend on those disks.
- Render's free PostgreSQL database has a 1 GB limit, no backups, and expires
  30 days after creation. Upgrade it before expiry to keep the data; after the
  additional 14-day grace period Render deletes it.
- The free Redis-compatible Key Value instance is in-memory and can lose its
  cache/rate-limit data when it restarts. It is not application data, but do
  not use this plan as a production security boundary.
- Render free web services cannot send SMTP traffic on ports 465/587. Use an
  email provider/API or a supported port, or configure email later.
- Four web services, Redis, and the database share the workspace's free allowances.
  Review Render's current usage and pricing before leaving this as a live
  service.

The Blueprint creates an empty database. If you are moving an existing
deployment, first migrate the database and copy every referenced object from
the old `uploads/` tree into the R2 bucket using the same `uploads/...` keys.
Do not direct production traffic to the new APIs until that migration is
verified.

This repository is prepared for Render deployment, but the Blueprint must be
connected and launched from your Render account. Never paste Render or R2
credentials into chat or commit them to the repository.

### Create or reset the Render admin account

The Blueprint does not create login accounts. To provision only
`admin@laxalab.com`, run `npm run admin:bootstrap` from the repository root in
an interactive local terminal. The command prompts for Render's external
PostgreSQL URL and a new password without echoing either secret. If the account
already exists, it also prompts for Render's external Redis URL so the cached
identity can be invalidated. It changes no other accounts and does not print or
save the password.

Find the external URLs in the Render dashboard under the `laxalab-postgres`
and `laxalab-redis` resources. If external access is blocked, allow only your
current IP in the resource's IP allow list, then remove that rule after the
bootstrap completes. Do not run `npx prisma db seed` for this operation: that
seed handles five accounts.

The admin must sign in at the admin frontend, set a personal password, and
complete the required two-factor authentication setup. Use a new password;
never reuse credentials exposed in chat or local files.

---

## Target 2: Railway

Railway deploys from this GitHub repository. Three services:

| Service    | Build command        | Start command       | Env var                          |
|-----------|---------------------|--------------------|----------------------------------|
| Backend    | `npm install`        | `npm run build && node dist/main.js` | `DATABASE_URL`, `JWT_SECRET`, SMTP, etc. |
| Frontend   | `npm install`        | `npm run build && npm start` (Next standalone) | `NEXT_PUBLIC_API_URL` (no `/api` suffix) |
| Postgres   | (Railway managed)    | —                  | internal `DATABASE_URL` connection |

Backend variables (all on the backend service dashboard; SMTP settings are
required to deliver email-verification and password-reset links):

```
DATABASE_URL, JWT_SECRET, FRONTEND_URL, GOOGLE_CLIENT_ID,
GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL, SMTP_HOST, SMTP_PORT,
SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, STRIPE_SECRET_KEY,
STRIPE_WEBHOOK_SECRET, ADMIN_EMAIL
```

Frontend variables:

```
NEXT_PUBLIC_API_URL=https://<your-railway-backend>/api   # no trailing /api stripped
NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_CURRENCY, NEXT_PUBLIC_GA4_ID, NEXT_PUBLIC_GTM_ID
```

> Note: the frontend build **bakes** `NEXT_PUBLIC_*` values into the bundle, so
> changing them requires a redeploy. In the Dockerfile the default
> `NEXT_PUBLIC_API_URL` already points at the real backend, so the build arg is
> only needed when the backend URL changes.

The migrations run automatically at backend container start (`prisma migrate deploy`).

### First-deploy assumption (no legacy data)

The `seatsTaken` column on `CourseOpening` (introduced with the
`20260925181018_webhook_events_and_seat_counter` migration) backfills itself
from existing non-rejected enrollments. The assumption is that this project has
**no legacy production data on first deploy**: a brand-new Railway Postgres is
created and `prisma migrate deploy` runs every migration including the backfill
against empty tables. If you ever import old data, re-run the backfill by
counting enrollments with `status NOT IN ('REJECTED','REVOKED')` per opening.

### Refund policy

- A refund is **only** possible from a `PAID` payment (admin/finance only;
  students cancel `PENDING` payments themselves).
- `refund()` marks the payment `REFUNDED`, sets `refundedAt`, **revokes** the
  linked enrollment (`REVOKED`), **releases the claimed seat**, and writes an
  audit log row — all in one transaction. A refunded enrollment never holds a
  seat and never appears as an active course member.
- Stripe webhook over-capacity settlement **auto-refunds**: if a paid
  PaymentIntent can't claim a seat because the opening filled up between
  checkout and settlement, the payment is refunded automatically, the student is
  emailed, and the opening seat counter is never touched.
- Financial records are **never deleted**; a refund keeps the original `Payment`
  row (status `REFUNDED`) for ledger integrity.

### Certificate issuance policy

- Ending a course **does not issue certificates automatically**. Instructors
  and admins manually select which approved students receive a certificate once
  the opening is `ENDED` (requires `course.certificateIssued = true`).
- Staff gate: ADMIN / COURSE_MANAGER anywhere; INSTRUCTORS only for openings
  they teach. `revoke()`/`reissue()` are admin/course-manager only.
- Everything is audit-logged; students get an in-app + email notification.

### Stripe webhook integrity

- The webhook is **idempotent**: each Stripe event id is recorded in a
  `WebhookEvent` table and duplicates short-circuit.
- The PaymentIntent is verified (`providerRef`, exact amount, currency) before
  any settlement; mismatches are logged and ignored (no enrollment granted).
- Settlement (payment `PAID` + enrollment `APPROVED` + seat claim + coupon
  usage + `WebhookEvent`) happens in a **single atomic transaction**.

---

## Target 3: Self-hosted Docker Compose

`docker-compose.prod.yml` runs PostgreSQL 18, separate public and admin NestJS
APIs, separate learner/teacher and admin Next.js frontends, nginx (100 MB
uploads), and Redis for shared cache/rate limits. The learner/teacher API and
frontend containers receive four times the relative Docker CPU weight of their
admin counterparts under CPU contention; idle CPU remains available to every
service. PostgreSQL, Redis, and nginx retain neutral weights because they are
shared infrastructure. This is prioritization, not a capacity guarantee or a
substitute for a measured load test. Nginx binds only `127.0.0.1:8080` on the host. A
`cloudflared` systemd service opens outbound connections to Cloudflare and
forwards public HTTPS hostnames to that loopback origin. No public HTTP or
HTTPS port is needed on the VPS. Postgres and Redis remain on a separate
private Compose network. Public and admin APIs use separate JWT secrets and
surface gates while sharing the same database and R2 bucket.

### Requirements

- Ubuntu 24.04 LTS (the host instructions below assume Ubuntu), Docker Engine,
  and Docker Compose v2
- A Cloudflare account with the domain already active on Cloudflare
  nameservers, plus permission to create a named Cloudflare Tunnel and publish
  hostnames.
- Key-based SSH access for VPS administration. Keep port 22 available until a
  separate Cloudflare Access SSH path has been configured and tested.

### 1. Secure and prepare the VPS

```bash
sudo apt update
sudo apt install -y ca-certificates curl git unattended-upgrades ufw
```

Install Docker Engine and the Compose plugin using Docker's official
[Ubuntu installation instructions](https://docs.docker.com/engine/install/ubuntu/).
Use SSH keys; after confirming a second key-based SSH session works, disable
SSH password and root login. Keep Ubuntu security updates enabled. Docker's
published app port is explicitly bound to loopback, not a public interface.

### 2. Configure application settings and start the private origin

```bash
git clone <repository-url> /opt/laxalab
cd /opt/laxalab
cp .env.production.example .env.production
cp .env.production.admin.example .env.production.admin
chmod 600 .env.production
chmod 600 .env.production.admin
# Edit .env.production with a secure editor; never commit or paste it into chat.
```

Set a unique `DB_PASS` and keep the public and admin `JWT_SECRET` values
equal to their current Railway values during the migration. The existing
services share that JWT secret, which also encrypts saved 2FA secrets; changing
it here would invalidate sessions and make those secrets unreadable. A later
rotation requires moving encryption to a separate stable key first. Copy the
application variables from the corresponding Railway API services into
`.env.production` (public) and `.env.production.admin` (admin);
do not copy Railway's `DATABASE_URL`, `REDIS_URL`, or generated `RAILWAY_*`
variables. Compose supplies the local database and Redis URLs. Preserve the
production R2 and Google OAuth credentials for the learner API. Google
sign-in and password-recovery endpoints are disabled on the admin API; the
admin login uses email/password and the existing 2FA flow. The learner
callback remains `https://api.laxalab.com/auth/google/callback`.

The production admin surface uses `admin.laxacyber.com`, and its API uses
`api.laxacyber.com`. Both hostnames route through the `laxalab-vps` Cloudflare
Tunnel to the VPS Nginx router. Do not attach either hostname to an admin
Worker; the Wrangler admin configs intentionally have no production routes.

After changing production routing or deploying the VPS:

1. Confirm proxied DNS and Tunnel ingress for `admin.laxacyber.com` and
   `api.laxacyber.com`, and verify TLS and the VPS health endpoints.
2. Set `ADMIN_DOMAIN=admin.laxacyber.com`,
   `ADMIN_API_DOMAIN=api.laxacyber.com`, and
   `NEXT_PUBLIC_ADMIN_FRONTEND_HOST=admin.laxacyber.com`. Keep the old admin
   frontend and API hostnames in `LEGACY_ADMIN_DOMAIN` and
   `ADMIN_API_ALIAS_DOMAIN` only during cutover; clear both after verification.
3. Set admin `FRONTEND_URL` and `CORS_ORIGINS` to include
   `https://admin.laxacyber.com`. Do not configure Google OAuth for the admin
   surface; Google sign-in and password-recovery endpoints return 404 there.
4. If Cloudflare Access is enabled for the deployment, protect both the new
   admin hostname and any temporary old hostname with an allow policy and MFA.
   Otherwise, keep the admin API's application authentication and authorization
   checks and require 2FA for privileged accounts; do not rely on an obscure
   hostname, robots.txt, or CORS as access control.
5. Test email/password login, 2FA, admin API calls, uploads, and health
   endpoints on both new hostnames. Confirm that Google sign-in and password
   recovery are unavailable on the admin surface. For any future hostname
   migration, remove old admin DNS aliases only after the new routes pass these
   checks.

A separate domain reduces accidental discovery through `laxalab.com` DNS
enumeration but does not make the admin host secret or secure by itself.
Also keep `DOMAIN` and `PUBLIC_API_DOMAIN` on the learner hostnames. The learner
frontend continues to use `NEXT_PUBLIC_API_URL=https://api.<learner-domain>/api`
and `NEXT_PUBLIC_SITE_URL=https://<learner-domain>`.

For the Render Blueprint, keep the admin browser API URL and Google OAuth
callback on the `laxalab-api-admin.onrender.com` service unless that service
has separately been assigned a verified custom domain. The `api.laxacyber.com`
hostname in the self-hosted Compose settings is for the VPS tunnel deployment;
do not mix the Render and VPS origins in one deployment.

R2 is required for the migrated production data so existing uploads remain
available; do not start either API without the existing R2 credentials. The
120 GB VPS disk also holds Docker images and PostgreSQL; monitor free space and
avoid keeping backups only on that same disk.

#### Configure transactional email with Resend

The backend sends mail through the Resend API over HTTPS. The VPS cannot reach
external SMTP on ports 465/587, although outbound HTTPS works. The apex domain
already has an SPF record for Zoho, so do not add a second SPF record there. To
keep existing mail delivery intact, add the dedicated sending subdomain
`notify.laxalab.com` in the Resend dashboard and publish the exact verification
records Resend provides in Cloudflare DNS. Keep existing website and MX records
intact; do not guess SPF/DKIM values. Once Resend marks the subdomain verified,
create a Resend API key and configure both `.env.production` and
`.env.production.admin`:

```dotenv
RESEND_API_KEY=<Resend API key>
MAIL_FROM=Laxalab <no-reply@notify.laxalab.com>
```

Keep the API key out of source control, browser code, and chat. Recreate both
API containers after setting the secret. Then send a verification email, a
payment receipt, and a course-start notice to controlled test inboxes and
confirm delivery in the Resend dashboard before relying on these messages.
Resend API and domain verification
instructions are in the [official send-email guide](https://resend.com/docs/api-reference/emails/send-email)
and [domain setup guide](https://resend.com/docs/add-a-domain).

On the VPS, the key can be entered without echoing it or putting it in shell
history by running `bash scripts/configure-resend-key.sh` from the release
directory. The script updates both protected environment files and recreates
only the public and admin API containers.

#### Importing the Railway database

Railway's source database runs PostgreSQL 18. Do not restore its dump into the
existing PostgreSQL 15 volume or change that volume's image in place. Take a
custom-format `pg_dump`, verify it with a matching PostgreSQL 18 `pg_restore`,
and restore into a new PostgreSQL 18 volume. Compare the core table counts and
the applied Prisma migration identifiers before switching the Compose database
volume. Compose defaults to the external volume `laxalab-postgres18-data`;
set `POSTGRES_DATA_VOLUME` in `.env.production` to a new volume name for an
isolated restore, and verify the running database container's volume mount
before directing traffic to it. Never restore over the active volume. Keep the
old volume and the Railway database untouched through the rollback window.

SMTP and Stripe variables are not present in the current Railway API
configuration. Do not fill them with placeholders: without a real SMTP
provider, verification and password-reset email cannot be delivered; without
Stripe, only the configured manual payment flow is available.

Start the app without exposing an external HTTP listener:

```bash
docker compose --parallel 1 --env-file .env.production -f docker-compose.prod.yml up -d --build db redis backend backend-admin frontend-learner frontend-admin nginx
docker compose --env-file .env.production -f docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:8080/api/health
```

Confirm the Nginx port mapping is exactly `127.0.0.1:8080->80/tcp`, not
`0.0.0.0:8080`. The HTTPS certificate is issued and managed at Cloudflare's
edge; the origin is reachable only from the VPS loopback interface.

The public API's `/api/` proxy strips that prefix because its controllers use
paths such as `/courses`; the admin API preserves `/api/` because its
controllers are registered under `/api/admin`. Compose restarts Nginx when an
application container is recreated so its cached Docker DNS addresses cannot
continue pointing at a replaced backend container.

### 3. Create and start a named Cloudflare Tunnel

1. In Cloudflare, open **Networking → Tunnels**, create a named tunnel, and
   choose a remotely managed tunnel. Add a published application route for a
   temporary hostname and set its origin service to
   `http://127.0.0.1:8080`. Copy the tunnel token from Cloudflare. Do not paste
   the token into chat, a command line, shell history, `.env.production`, or a
   committed file. The installer below accepts it either through a hidden
   terminal prompt or from stdin for a secure non-interactive transfer; it
   stores it in `/etc/cloudflared/tunnel-token` with `root:cloudflared`
   ownership and mode `0640`. For this remotely managed tunnel, use its token;
   `cloudflared tunnel login` is for locally managed tunnels and is not
   required.
2. Copy this repository version to the server and run the installer from the
   repository root. It verifies the local Nginx origin first, installs
   Cloudflare's signed Ubuntu package, runs the connector as a dedicated
   unprivileged user, and does not change firewall or DNS rules:

   ```bash
   sudo bash scripts/install-cloudflare-tunnel.sh
   ```

3. Verify the connector and temporary hostname:

   ```bash
   sudo systemctl status cloudflared --no-pager
   sudo journalctl -u cloudflared -n 50 --no-pager
   curl -fsS https://tunnel-test.<domain>/api/health
   ```

   The health response must come from the VPS application and report the
   database as `up`. Load the temporary hostname in a browser to verify the
   page and static assets. Because the production frontend bundle and CORS
   allow-list still use the final domain, do not treat a temporary hostname as
   a full login/API workflow test. Keep the existing Railway DNS records until
   the Tunnel path is verified and any required database/uploads migration is
   complete.

4. Add the final apex and `www` hostnames to the same tunnel, each routed to
   `http://127.0.0.1:8080`. Only after the temporary hostname is verified,
   remove the existing Railway `A`/`CNAME` records that conflict and let
   Cloudflare create the tunnel DNS routes. Do not point an `A` record at the
   VPS address. Confirm both public hostnames resolve through Cloudflare and
   return the expected application before the final cutover. For an existing
   production platform, do not change DNS until its database and uploaded files
   have been migrated and verified on this VPS.

   If production must remain on its current provider during migration, you can
   put its existing HTTP(S) services behind Cloudflare first by changing their
   existing web CNAME records from **DNS only** to **Proxied** without changing
   their targets. Keep MX, mail-verification, DKIM, SPF, and other non-web
   records DNS-only. This hides the web origins behind Cloudflare but does not
   move the application, database, or files to the VPS; do not describe that
   state as a VPS cutover. For hostnames not configured at the current origin,
   add a redirect to a working canonical hostname instead of leaving a broken
   public route.

Enable Cloudflare's **Always Use HTTPS** for the zone after confirming the
temporary hostname works. Cloudflare provides the visitor-facing TLS
certificate; do not add a public origin certificate or expose an origin port.
Use **TLS 1.2** as the minimum edge protocol unless the application has a
documented compatibility requirement for older clients. Keep the SSL/TLS mode
on **Full (strict)** only after every proxied origin has a valid certificate
for its configured hostname; a Cloudflare Tunnel route to an HTTP loopback
origin does not need a publicly exposed origin listener.

Cloudflare Tunnel encrypts traffic from the VPS connector to Cloudflare; HTTPS
for visitors terminates at Cloudflare. The connector initiates outbound
connections, so inbound TCP 80 and 443 are not required. Once the tunnel and
both final routes have been tested, close TCP 80/443 in **both** the VPS
provider firewall and UFW, then verify the only intended direct inbound port
is SSH:

```bash
sudo ufw status numbered
sudo ufw delete allow 80/tcp
sudo ufw delete allow 443/tcp
sudo ufw status verbose
```

Keep SSH port 22 reachable by key for administration. Do not close it unless
Cloudflare Access for SSH has separately been configured and tested from a
second session. The application origin remains loopback-only even if a future
firewall rule is accidentally added.

### 4. Verify and operate

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=100 backend backend-admin nginx
curl -I https://<domain>/
curl -fsS https://<domain>/api/health
curl -fsS https://api.<domain>/health
curl -fsS https://mh2o-admin-api.<domain>/health
sudo systemctl is-active cloudflared
```

Both APIs apply Prisma migrations automatically at startup. For a fresh,
empty database only, create the initial administrator from the admin API
container. A database restored from Railway already contains its users; do not
run the bootstrap command on a migrated database.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec backend-admin node scripts/bootstrap-admin.mjs
```

The command requires interactive input, creates only a new admin account, and
does not reset an existing account. Enter the email to confirm and set a
one-time password (hidden while typing). Sign in, change that password, and
configure two-factor authentication. Do not copy development/test accounts
or credentials into production.

The production Docker images are pinned to registry manifest digests so a
rebuild does not silently switch to a different image. Refresh these digests
deliberately after checking the upstream release and security advisories. The
database container refuses the sample or a password shorter than 32 characters;
the backend refuses a JWT secret shorter than 32 characters or one that still
contains a recognizable placeholder. PostgreSQL 18 uses a new named volume;
the old PostgreSQL 15 volume is intentionally retained until the migrated
database is fully verified and the rollback window has passed.

To deploy an update, first take and verify a backup, then pull the intended
release and rebuild:

```bash
git pull --ff-only
docker compose --parallel 1 --env-file .env.production -f docker-compose.prod.yml up -d --build
```

Run upgrades during a maintenance window when migrations or data changes are
involved. Keep the current database and uploads backups until the new release
has been verified.

### Environment mapping (Compose => service)

| `.env.production` key      | Used by                                            |
|----------------------------|----------------------------------------------------|
| `DB_USER`/`DB_PASS`/`DB_NAME` | Postgres + backend `DATABASE_URL`               |
| Compose-managed `REDIS_URL` | Private Redis cache and shared rate limits      |
| `PORT`                     | both API containers (must stay `3000`)              |
| `JWT_SECRET`               | Both APIs; keep the imported Railway value shared   |
| `.env.production.admin` JWT | Must match the public API during migration; rotate only after saved 2FA secrets use a separate stable encryption key |
| `NEXT_PUBLIC_API_URL`      | public frontend build arg (baked into bundle)       |
| `NEXT_PUBLIC_ADMIN_API_URL` | admin frontend build arg (baked into bundle)        |
| `DOMAIN` and API host keys | Nginx `server_name` values                          |
| remaining service values   | the matching public or admin API runtime            |

### Backups

Store database and uploads backups encrypted and off the VPS (for example, in
object storage with restricted credentials). Test restoring them before relying
on the backups. Take a consistent backup or schedule maintenance if writes
must not occur during the database/files backup. These commands create
unencrypted archives: point the destination at an encrypted mounted location
or encrypt the files before transferring them off the VPS.

```bash
set -o pipefail
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  | gzip > "/secure-backup-location/laxalab-$(date -u +%F-%H%M).sql.gz"
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T backend \
  tar -czf - -C /usr/src/app/uploads . \
  > "/secure-backup-location/laxalab-uploads-$(date -u +%F-%H%M).tar.gz"
```

The uploads archive can contain private user files; protect it like the
database dump. Redis is ephemeral cache/rate-limit state and does not need
backing up.
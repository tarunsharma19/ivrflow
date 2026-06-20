# Call Agent

Multi-client outbound voice campaign platform. Upload contacts, run automated Hindi IVR calls through Plivo, capture DTMF (1/2) responses, record calls, and trigger WhatsApp / SMS / webhook follow-ups per response. See `PRD.md` for the full product spec.

## Stack

- **API:** Node.js 20, Express, TypeScript, Prisma, Postgres, Redis (BullMQ).
- **Web:** Next.js 14 (App Router), Tailwind, TanStack Query.
- **Telephony:** Plivo Voice API + Plivo SMS.
- **WhatsApp:** Meta Cloud API (default) or Gupshup/Wati (configurable).
- **Storage:** S3-compatible (MinIO locally).
- **Infra:** docker-compose for local dev (Postgres, Redis, MinIO, api, worker, web).

## Repo layout

```
call agent/
├── PRD.md                       Product spec (read this first)
├── CLAUDE.md                    Instructions for Claude Code
├── docker-compose.yml
├── package.json                 npm workspaces root
├── apps/
│   ├── api/                     Express + Prisma backend
│   │   ├── prisma/schema.prisma Source of truth for the data model
│   │   ├── src/
│   │   │   ├── index.ts         HTTP entry
│   │   │   ├── worker.ts        BullMQ workers
│   │   │   ├── lib/             auth, prisma, plivo, logger, error-handler
│   │   │   └── routes/          auth, clients, campaigns, contacts, calls, analytics, webhooks
│   │   └── .env.example
│   └── web/                     Next.js dashboard
│       └── src/app/             clients, campaigns, calls, analytics pages
└── packages/
    └── shared/                  Shared TS types (Client, Campaign, CallAttempt, …)
```

## Local setup

```bash
# 1. install deps (workspaces)
npm install

# 2. start Postgres + Redis + MinIO
npm run docker:up

# 3. copy env templates
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env

# 4. migrate + seed the database
npm --workspace apps/api run db:migrate
npm --workspace apps/api run db:seed

# 5. run api + web together
npm run dev
# api → http://localhost:4000   web → http://localhost:3000

# 6. (separate terminal) start the background worker
npm --workspace apps/api run worker
```

Seed credentials:

- Super admin: `admin@callagent.local` / `changeme-super`
- Client admin: `admin@abcrealty.local` / `changeme-client`

## Exposing webhooks in dev

Plivo posts webhooks to `PUBLIC_BASE_URL` over the public internet. In local dev use ngrok or cloudflared:

```bash
ngrok http 4000
# copy https URL → set PUBLIC_BASE_URL in apps/api/.env → restart the api
```

## What's built vs. TODO

This scaffold contains:

- Complete Prisma data model (multi-tenant) and seed.
- Auth (`POST /api/v1/auth/login`) + JWT middleware.
- Client CRUD (list, create, get, patch).
- Campaign CRUD + analytics stubs.
- Plivo webhook handlers for `answer`, `dtmf`, `hangup`, `recording`, `fallback` with XML responses for Hindi TTS + 1/2 DTMF capture.
- BullMQ queues (`outbound-call`, `automation`, `retry`) — worker handlers are stubs marked `TODO(claude-code)`.
- Next.js dashboard skeleton (clients / campaigns / calls / analytics pages).
- docker-compose for Postgres / Redis / MinIO / api / worker / web.

Search for `TODO(claude-code)` to find every spot that still needs implementation.

## Required external services

You will need to obtain credentials for these before you can place a real call:

1. **Plivo** — Voice + SMS account, a verified caller ID, AUTH_ID and AUTH_TOKEN.
2. **WhatsApp BSP** — Meta Cloud API access token + phone number ID, OR Gupshup/Wati API key.
3. **Object storage** — MinIO bundled for local dev; AWS S3 / Cloudflare R2 for prod.
4. **Public webhook URL** — ngrok in dev, a real domain in prod.

See `apps/api/.env.example` for the full list.

## Next steps for Claude Code

Open `CLAUDE.md` — it contains the implementation order, conventions, and the exact prompts to give Claude Code.

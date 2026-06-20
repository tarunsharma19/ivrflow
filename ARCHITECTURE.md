# Architecture

IVRFlow is a monorepo for running multi-tenant outbound IVR campaigns with post-call automations.

## High-level flow

```mermaid
flowchart LR
  Dashboard[Next.js Dashboard] --> API[Express API]
  API --> Database[(Postgres)]
  API --> Queue[(Redis BullMQ)]
  Worker[Worker] --> Queue
  Worker --> Telephony[Plivo or Twilio]
  Telephony --> Webhooks[Webhook Routes]
  Webhooks --> API
  Worker --> Automations[WhatsApp SMS Webhooks]
  API --> Storage[S3 or MinIO]
```

## Monorepo layout

```
ivrflow/
├── apps/api/          Express + Prisma API and BullMQ workers
├── apps/web/          Next.js 14 dashboard (App Router)
├── packages/shared/   Shared TypeScript types
├── docker-compose.yml Local Postgres, Redis, MinIO
└── PRD.md             Product requirements
```

## Runtime components

### API (`apps/api/src/index.ts`)

- REST API under `/api/v1`
- JWT authentication
- CRUD for clients, campaigns, contacts, automations, analytics
- Plivo/Twilio webhook endpoints (no JWT; signature validation in production)

### Worker (`apps/api/src/worker.ts`)

Three BullMQ queues:

| Queue | Purpose |
|-------|---------|
| `outbound-call` | Place calls, respect quiet hours and campaign status |
| `automation` | Dispatch WhatsApp, SMS, webhooks after DTMF |
| `retry` | Re-queue failed/busy/no-answer attempts per policy |

### Web dashboard (`apps/web`)

- TanStack Query + Axios to the API
- Pages: clients, campaigns, calls, analytics
- Campaign wizard supports recorded IVR (MVP) and experimental live AI mode

## Data model

Postgres via Prisma. Key relationships:

- `Client 1—N Campaign`
- `Campaign 1—N Contact`
- `Contact 1—N CallAttempt`
- `CallAttempt 1—N CallEvent`
- `CallAttempt 0..1 Recording`
- `Campaign 1—N AutomationRule`
- `CallAttempt 1—N AutomationTrigger`

See [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma) for the source of truth.

## Telephony abstraction

`apps/api/src/lib/telephony.ts` routes outbound calls to Plivo or Twilio based on `Campaign.telephonyProvider`.

Webhook URLs are built from `PUBLIC_BASE_URL`:

- Answer: plays Hindi script (OpenAI-generated audio or carrier TTS) and `<GetDigits>` for 1/2
- DTMF: records digit, enqueues automations, plays follow-up audio
- Hangup / recording / fallback: update `CallAttempt` and storage

## Automations

`AutomationRule` rows map triggers (`press_1`, `press_2`, `no_response`) to actions:

- `whatsapp` — Meta Cloud API template message
- `sms` — Plivo SMS
- `webhook` — signed JSON POST
- `save_response` — persist outcome without external dispatch

Idempotency: `AutomationTrigger.dedupeKey = "${callAttemptId}:${automationRuleId}"`.

## Object storage

Recordings are copied from the telephony provider into S3-compatible storage (MinIO locally). Signed URLs are generated on demand for dashboard playback.

## Environment variables

See [`apps/api/.env.example`](apps/api/.env.example). Required for local dev:

- `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`
- `PUBLIC_BASE_URL` (HTTPS tunnel in dev for webhooks)

Required for real calls (pick one telephony provider):

- Plivo: `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `PLIVO_CALLER_ID`
- Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_CALLER_ID`

Optional:

- WhatsApp (`META_WA_*`), OpenAI TTS (`OPENAI_API_KEY`), S3/MinIO

## Security notes

- Never commit `.env` files
- Mask phone numbers in production logs (`maskPhoneE164` in `apps/api/src/lib/phone.ts`)
- Validate Plivo/Twilio webhook signatures when `NODE_ENV=production`
- Use suppression lists and quiet hours before placing outbound calls

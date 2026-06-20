# IVRFlow

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)](tsconfig.base.json)

**Open-source outbound IVR campaign platform for customer engagement at scale.**

Upload contacts, run automated voice calls through Plivo or Twilio, capture DTMF (`1` / `2`), record calls, and trigger WhatsApp / SMS / webhook follow-ups — with a multi-tenant dashboard and analytics.

> **Status: Alpha / developer preview** — core flows work; production hardening and compliance tooling are active contribution areas. See [ROADMAP.md](ROADMAP.md).

If this project saves you time, **[give it a star](https://github.com/tarunsharma19/ivrflow)** — it helps other teams discover open-source IVR infrastructure.

## Why IVRFlow?

Outbound voice campaigns are often expensive, opaque, and hard to automate compliantly. IVRFlow gives you:

- **Self-hosted control** — your data, your telephony accounts, your automations
- **Provider flexibility** — Plivo or Twilio, with configurable scripts and voices
- **DTMF-driven workflows** — capture `1` / `2`, then fire WhatsApp, SMS, or webhooks
- **Multi-tenant** — one platform, many clients, role-based access
- **Regional defaults** — E.164 phone normalization, quiet hours, suppression lists (India-ready out of the box)

## Features

| Capability | Status |
|------------|--------|
| Multi-client dashboard | Built |
| Campaign wizard (recorded IVR) | Built |
| Contact CSV/XLSX upload + dedupe | Built |
| Outbound calls (Plivo / Twilio) | Built |
| DTMF capture + follow-up audio | Built |
| WhatsApp / SMS / webhook automations | Built |
| Call recordings → S3/MinIO | Partial |
| Analytics + exports | Partial |
| OpenAI TTS script audio | Built |
| Live AI voice mode | Experimental |

## Architecture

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

Details: [ARCHITECTURE.md](ARCHITECTURE.md)

## Quickstart

### Prerequisites

- Node.js 20+
- Docker (for Postgres, Redis, MinIO)
- Optional for real calls: Plivo or Twilio account, WhatsApp BSP credentials

### 1. Clone and install

```bash
git clone https://github.com/tarunsharma19/ivrflow.git
cd ivrflow
npm install
```

### 2. Start infrastructure

```bash
npm run docker:up
```

### 3. Configure environment

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

### 4. Migrate and seed

```bash
npm run db:migrate
npm run db:seed
```

### 5. Run the stack

```bash
# Terminal 1 — API + web
npm run dev

# Terminal 2 — background worker
npm --workspace apps/api run worker
```

- API: http://localhost:4000
- Dashboard: http://localhost:3000

**Seed credentials**

| Role | Email | Password |
|------|-------|----------|
| Super admin | `admin@ivrflow.local` | `changeme-super` |
| Client admin | `admin@abcrealty.local` | `changeme-client` |

### 6. Expose webhooks (required for live calls)

Telephony providers post webhooks to your API over the public internet:

```bash
ngrok http 4000
# Set PUBLIC_BASE_URL=https://your-tunnel.ngrok.io in apps/api/.env and restart the API
```

## Provider setup

| Provider | Required env vars | Notes |
|----------|-------------------|-------|
| **Plivo** | `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `PLIVO_CALLER_ID` | Default telephony provider |
| **Twilio** | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_CALLER_ID` | Set per client or campaign |
| **WhatsApp** | `META_WA_PHONE_NUMBER_ID`, `META_WA_ACCESS_TOKEN` | Template messages required for promos |
| **OpenAI TTS** | `OPENAI_API_KEY` | Optional; generates campaign script audio |
| **Storage** | `S3_*` vars | MinIO bundled for local dev |

See [apps/api/.env.example](apps/api/.env.example) for the full list (required vs optional).

## Compliance

IVRFlow includes building blocks — **you are responsible for lawful use** in your region:

- Obtain **consent** before outbound promotional calls
- Maintain **suppression / do-not-call lists** per client
- Respect **quiet hours** per campaign (configurable timezone)
- Follow local SMS and messaging regulations (e.g. DLT templates in India, WhatsApp template approval)

Read [ROADMAP.md](ROADMAP.md) for planned compliance tooling. Contributions welcome.

## Repo layout

```
ivrflow/
├── apps/api/              Express + Prisma API, BullMQ workers, webhooks
├── apps/web/              Next.js dashboard
├── packages/shared/       Shared TypeScript types
├── PRD.md                 Product spec
├── ARCHITECTURE.md        System design
├── ROADMAP.md             What's built vs planned
└── CONTRIBUTING.md        How to contribute
```

## Contributing

We welcome PRs for telephony providers, WhatsApp BSPs, analytics, compliance docs, UI polish, and deployment recipes.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md)
2. Pick a [`good first issue`](https://github.com/tarunsharma19/ivrflow/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or open a Discussion
3. Fork, branch, test (`npm run lint && npm run build && npm run test`), and open a PR

**Areas we need help:** Plivo/Twilio hardening, regional compliance docs, analytics charts, RBAC audit, Gupshup/Wati adapters, deployment guides.

## Security

Report vulnerabilities privately — see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) — use freely, attribution appreciated.

---

**Star the repo** if you want more open-source voice-campaign tooling.

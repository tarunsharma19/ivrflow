# CLAUDE.md — instructions for Claude Code working in this repo

This file is loaded automatically when Claude Code runs in this directory. Read it before making changes.

## Project at a glance

Multi-client outbound voice campaign platform. The MVP is a **dumb IVR**: Plivo plays a fixed Hindi script, captures keypad 1 or 2, records the call, and fires WhatsApp / SMS / webhook automations based on the digit pressed. There is **no conversational AI** in v1.

Read these first, in order:

1. `PRD.md` — full product spec (data model, business rules, milestones, acceptance criteria).
2. `apps/api/prisma/schema.prisma` — source of truth for the data model.
3. `apps/api/src/routes/webhooks.ts` — the Plivo webhook flow is the critical path.

## Build order (recommended)

Work through these milestones in order. Each one is a complete, testable slice.

### M1 — Foundations
- `npm install` and verify `npm run dev` boots api on :4000 and web on :3000.
- `npm run docker:up` (Postgres, Redis, MinIO).
- `npm --workspace apps/api run db:migrate` (creates schema from `prisma/schema.prisma`).
- `npm --workspace apps/api run db:seed` (creates super admin + demo client).
- Confirm `POST /api/v1/auth/login` returns a JWT.

### M2 — Clients & campaigns
- Implement super-admin-only middleware checks already in `routes/clients.ts`.
- Build out `apps/web/src/app/clients/page.tsx` to call `GET /clients` and render a table with a create-client modal.
- Same for `apps/web/src/app/campaigns/page.tsx` (filter by `?clientId=`).
- Add a campaign create wizard: name, script, voice, DTMF actions, retry policy, quiet hours.

### M3 — Contacts
- Implement `POST /api/v1/contacts/upload/:campaignId` (multer is already wired).
- Parse CSV with `csv-parse` and XLSX with `xlsx`.
- Normalize numbers to E.164 with `libphonenumber-js` (default region `IN`).
- Compute `dedupeHash = sha256(campaignId + phoneE164)` and bulk insert with `skipDuplicates`.
- Cross-check against `SuppressionEntry` for the campaign's client.

### M4 — Outbound calling
- Implement `POST /campaigns/:id/test-call` — place a single Plivo call via `plivoClient.calls.create({ from, to, answer_url, hangup_url, record: true, ... })`.
- Implement `POST /campaigns/:id/start` — load contacts in `pending` and `outboundQueue.add()` per contact.
- Implement the `outbound-call` worker in `apps/api/src/worker.ts`:
  - Pull a contact + campaign.
  - Respect quiet hours (skip and re-schedule if outside window).
  - Respect concurrency cap (BullMQ worker concurrency + client-level rate limit).
  - Place the call. Store `plivoCallUuid` on the `CallAttempt`.
- Wire `answer_url` to `/webhooks/plivo/answer/:campaignId/:callAttemptId` (already returns Hindi `<Speak>` + `<GetDigits>`).
- Verify Plivo signatures (`verifyOrSkip` is already in `routes/webhooks.ts`).
- Test end-to-end with ngrok.

### M5 — Automations
- Implement DTMF → automation enqueue in `webhooks.ts` `dtmf` handler: look up `AutomationRule` by `(campaignId, trigger)` where `trigger` matches `press_1` / `press_2` / `no_response`, then `automationQueue.add()` one job per matching rule.
- Implement the `automation` worker:
  - Compute `dedupeKey = "${callAttemptId}:${automationRuleId}"`.
  - Upsert an `AutomationTrigger` row with `dedupeKey` (unique constraint guarantees idempotency).
  - Dispatch via the configured provider:
    - **WhatsApp:** Meta Cloud API `POST /{phone_number_id}/messages` with a **template** message (promotional messages must use a pre-approved template).
    - **SMS:** Plivo `messages.create({ src, dst, text })`. Indian numbers require a DLT-approved template.
    - **Webhook:** signed `POST` to the configured URL with `{ callAttemptId, contact, dtmfKey, campaignId }`.
  - Record `providerMessageId` and `response` on the trigger.

### M6 — Recordings & analytics
- In `webhooks.ts` `recording` handler (already stubbed), copy the recording from Plivo's URL into MinIO/S3, set `storageKey`, generate signed URLs on demand for playback.
- Flesh out `routes/analytics.ts` aggregations (counts by status, dtmf, average duration, cost sum).
- Build `apps/web/src/app/calls/page.tsx` with a table + filters + inline audio player using the signed URL.
- Build `apps/web/src/app/analytics/page.tsx` with simple bar/line charts (Recharts is fine to add).

### M7 — Hardening
- RBAC: enforce per-client access (`requireClientRole('client_admin' | 'operator' | 'viewer')` middleware reading `req.clientId` and looking up `ClientUser`).
- Audit log: write to `AuditLog` on every create/update/delete in `clients`, `campaigns`, `automations`, `suppression`.
- Retry policy: `retry` worker re-enqueues failed/busy/no-answer calls per campaign `retryPolicy`.
- Quiet hours: enforce in dispatcher; schedule jobs with `delay` to next allowed window.

## Conventions

- **TypeScript strict mode everywhere.** No `any` without a comment.
- **All shared types live in `packages/shared/src/index.ts`** — import via `@call-agent/shared` from both api and web.
- **Prisma is the source of truth** for the data model. Update `schema.prisma`, run `prisma migrate dev --name <change>`, then update `packages/shared` types.
- **Validation:** use Zod schemas at the edge of every route. Look at `routes/auth.ts` for the pattern.
- **Errors:** throw `new HttpError(status, message, details)` from `lib/error-handler.ts`. The middleware handles the response.
- **Logging:** `import { logger } from '../lib/logger.js'`. Don't `console.log` in src.
- **Webhooks:** ack fast (< 500 ms). Heavy work goes on a queue. Always validate Plivo signature in production.
- **Idempotency:** every automation dispatch must use a `dedupeKey` so re-deliveries don't double-send WhatsApp/SMS.
- **Money/PII:** never log full phone numbers in prod-level log lines; mask the middle six digits.

## Phone number normalization

Always store as E.164. Indian inputs should default to region `IN`:

```ts
import { parsePhoneNumberFromString } from 'libphonenumber-js';
const p = parsePhoneNumberFromString(raw, 'IN');
if (!p?.isValid()) throw new HttpError(400, 'invalid_phone');
const e164 = p.number; // "+91XXXXXXXXXX"
```

## Hindi script + Plivo XML

The `answer` webhook already returns:

```xml
<Response>
  <GetDigits action=".../dtmf/..." method="POST" timeout="8" numDigits="1" retries="1" validDigits="12">
    <Speak language="hi-IN" voice="Aditi">…campaign script…</Speak>
  </GetDigits>
  <Speak language="hi-IN" voice="Aditi">कृपया दोबारा कोशिश करें। धन्यवाद।</Speak>
</Response>
```

To use a pre-recorded MP3 instead of TTS, swap `<Speak>` for `<Play>https://…audio.mp3</Play>`.
The `language` and `voice` come from the campaign row; the script comes from `Campaign.scriptText`.

## Things you do NOT need to build for MVP

- Real-time ASR / transcription.
- Conversational/agentic AI.
- Inbound IVR trees beyond 1 / 2.
- Browser/SIP dialer for agents.
- Predictive dialing.
- Multi-language UI (English only for v1; the **calls** are Hindi).

## How to run the test loop while implementing

```bash
# terminal 1
npm run docker:up
npm --workspace apps/api run dev

# terminal 2
npm --workspace apps/api run worker

# terminal 3
npm --workspace apps/web run dev

# terminal 4 (Plivo webhooks)
ngrok http 4000
# paste https URL into apps/api/.env as PUBLIC_BASE_URL, restart api
```

Then in the dashboard: create a client → create a campaign → upload a CSV with your own number → run a test call → verify the call lands, DTMF is captured, and the AutomationTrigger row is created.

## When in doubt

- Re-read `PRD.md` section 5 (functional requirements) and section 6 (business rules).
- Search for `TODO(claude-code)` for the exact next slot to fill.
- Prefer small, testable PRs along the milestone boundaries above.

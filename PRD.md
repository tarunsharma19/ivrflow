# Product Requirements Document — IVRFlow (Outbound Voice Campaign Platform)

**Owner:** Tarun Sharma
**Status:** Draft v1.0
**Last updated:** 2026-05-24

---

## 1. Summary

A multi-client outbound calling platform that lets an admin upload contact lists, run automated Hindi promotional voice calls through Plivo, capture DTMF (1/2) responses, record calls, and trigger follow-up actions (WhatsApp, SMS, webhook, callback task) per response. All call activity is tracked per client and per campaign in a dashboard with analytics and exports.

The MVP is a **dumb IVR-style agent**, not a conversational AI. It plays a fixed Hindi script and routes on keypad input only.

---

## 2. Goals and non-goals

### Goals (MVP)
- Multi-tenant: one platform manages many clients with isolated data.
- CSV/Excel upload → validate → dedupe → call.
- Plivo outbound call with Hindi TTS or pre-recorded audio.
- DTMF capture for keys 1 and 2.
- Call recording stored in object storage with signed URLs.
- Post-call automation: WhatsApp, SMS, webhook.
- Dashboard with call logs, recordings, response distribution, exports.
- Role-based access (super admin, client admin, operator, viewer).

### Non-goals (MVP)
- Conversational/agentic AI.
- Real-time ASR / transcription (stub only; can be added later).
- Inbound calls and IVR trees beyond 1/2.
- Browser/SIP dialer for human agents.
- Predictive dialing.

---

## 3. Personas

- **Super admin** — runs the platform, creates clients, manages billing.
- **Client admin** — manages campaigns, contacts, recordings, and analytics for one client only.
- **Campaign operator** — uploads contacts, launches/pauses campaigns, runs test calls.
- **Viewer** — read-only access to dashboards and exports.
- **Call recipient** — the end consumer who receives the call and presses 1 or 2.

---

## 4. End-to-end user flow

1. Super admin signs in and creates a **Client** (logo, contacts, sender preferences).
2. Client admin or super admin creates a **Campaign** under that client (script, DTMF actions, retry policy, schedule window).
3. Operator uploads a CSV/Excel of contacts; system validates and dedupes against campaign + global suppression list.
4. Operator previews the Hindi script (or uploaded audio) and runs a **test call** to one or more numbers.
5. Operator launches the campaign. The dispatcher pulls contacts in batches and places Plivo calls with configured concurrency.
6. Plivo plays the Hindi message and listens for DTMF.
7. Plivo posts webhooks (`AnsweredUrl`, `HangupUrl`, `RecordUrl`, DTMF action URL). The API ingests events, updates `CallAttempt`, stores recording URL, and enqueues post-call automation.
8. Automation worker dispatches WhatsApp/SMS/webhook per the DTMF rule. Result is logged in `AutomationTrigger`.
9. Dashboard updates analytics in near-real-time. Operator can export results.

---

## 5. Functional requirements

### 5.1 Client management
- Create, edit, archive clients.
- Per-client: logo, contact info, billing reference, allowed sender IDs, default Hindi voice (male/female, formal/informal), default automation channels.
- Client-scoped suppression list (do-not-call).
- Per-client users and roles.

### 5.2 Campaign management
- Belongs to exactly one client.
- Fields: name, purpose, script text or audio URL, language (default `hi-IN`), DTMF action map, retry policy, max attempts, time-window (quiet hours), concurrency cap, recording on/off, AMD on/off.
- Lifecycle: `draft` → `ready` → `running` → `paused` → `completed` → `archived`.
- Start / pause / stop / resume controls.

### 5.3 Contact upload
- Accept `.csv`, `.xlsx`.
- Column mapping UI (name, phone, tag, city, source, custom fields).
- Validation: E.164 normalization for India (`+91`), strip invalid rows, report rejects.
- Dedupe inside the campaign and against the client suppression list.
- Stored as `Contact` linked to one campaign.

### 5.4 Calling
- Outbound via Plivo `POST /Call/`.
- Hindi voice playback via Plivo `<Speak>` (TTS, `language="hi-IN"`) or `<Play>` for uploaded MP3/WAV.
- `<GetDigits>` with `numDigits=1`, `timeout=8`, `validDigits="12"` and `action` callback for DTMF.
- Recording enabled via `record=true` on the call or `<Record>` inside XML.
- Webhook URLs: `answer_url`, `hangup_url`, `record_url`, `fallback_url`.
- Optional Plivo AMD (`machine_detection=true`).
- Per-attempt status: `queued`, `dialing`, `ringing`, `in_progress`, `completed`, `busy`, `no_answer`, `failed`.

### 5.5 DTMF handling
- Key `1` → run automation tied to `on_press_1`.
- Key `2` → run automation tied to `on_press_2`.
- No input → mark `no_response`, schedule retry per policy.
- Invalid key → re-prompt once then hang up.

### 5.6 Automations
- Types: `whatsapp`, `sms`, `email`, `webhook`, `callback_task`, `crm_update`.
- Configured per campaign, per DTMF outcome.
- Worker is idempotent and de-dupes per `(contact_id, campaign_id, automation_id)`.
- Result stored in `AutomationTrigger` with provider response.

### 5.7 Recording
- Store provider URL plus a copy in our object storage (S3-compatible).
- Signed URLs with 24-hour expiry for playback.
- Retention policy configurable per client (default 90 days).

### 5.8 Dashboard
- Global: client list, system health, total spend.
- Per client: campaigns, call totals, response mix, suppression list, users.
- Per campaign: attempted, answered, busy, no-answer, failed, press 1 %, press 2 %, no-response %, avg duration, cost estimate, recording count, automations fired.
- Call log table with filters (campaign, date, status, response, number), search, CSV export.
- Recording playback in-line.

### 5.9 Test call mode
- Send a one-off call to a phone number without affecting campaign stats.
- Useful for QA-ing the script before launch.

---

## 6. Business rules

- Never call the same contact twice in the same campaign unless `allow_duplicate_calls=true`.
- Respect quiet hours per campaign (default 09:00–20:00 IST).
- Honor global and client-scoped suppression lists.
- If a call fails with a permanent error code, do not retry.
- Retry only `busy`, `no_answer`, and transient `failed` per policy (default: 2 retries, 30 min apart).
- Automations must be idempotent — never send duplicate WhatsApp/SMS for the same trigger.
- Full audit log for create/update/delete on Client, Campaign, AutomationRule, SuppressionList.

---

## 7. Data model (Postgres)

Top-level relationships:
- `Client 1—N Campaign`
- `Campaign 1—N Contact`
- `Contact 1—N CallAttempt`
- `CallAttempt 1—N CallEvent`
- `CallAttempt 0..1 Recording`
- `CallAttempt 1—N AutomationTrigger`
- `Campaign 1—N AutomationRule`
- `Client 1—N SuppressionEntry`
- `Client 1—N ClientUser` (and `User N—M Client` via `ClientUser`)

Key tables (fields summarized; see `apps/api/prisma/schema.prisma` for the source of truth):

- **User** — id, email, name, password_hash, global_role (`super_admin`, `none`).
- **Client** — id, name, slug, logo_url, contact_email, contact_phone, default_voice, default_caller_id, archived_at.
- **ClientUser** — id, client_id, user_id, role (`client_admin`, `operator`, `viewer`).
- **Campaign** — id, client_id, name, status, script_text, audio_url, voice, language, dtmf_action_map (jsonb), retry_policy (jsonb), quiet_hours (jsonb), concurrency, record, amd, created_by.
- **Contact** — id, campaign_id, name, phone_e164, tag, city, source, custom (jsonb), dedupe_hash, status.
- **CallAttempt** — id, contact_id, campaign_id, plivo_call_uuid, started_at, ended_at, duration_sec, status, hangup_cause, dtmf_key, retry_count, cost_estimate, notes.
- **CallEvent** — id, call_attempt_id, kind (`initiated`, `ringing`, `answered`, `dtmf`, `hangup`, `recording_ready`, `amd_result`), payload (jsonb), received_at.
- **Recording** — id, call_attempt_id, provider_url, storage_key, duration_sec, size_bytes, expires_at.
- **AutomationRule** — id, campaign_id, trigger (`press_1`, `press_2`, `no_response`), action_type, config (jsonb), enabled.
- **AutomationTrigger** — id, call_attempt_id, automation_rule_id, status, provider, provider_message_id, response (jsonb), dispatched_at.
- **SuppressionEntry** — id, client_id, phone_e164, reason, added_by, added_at.
- **AuditLog** — id, actor_user_id, client_id, entity, entity_id, action, before (jsonb), after (jsonb), at.

---

## 8. APIs (high level)

All routes under `/api/v1`. JWT auth. Tenant scoped via `X-Client-Id` header for client-admin tokens.

- `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`
- `GET/POST /clients`, `GET/PATCH/DELETE /clients/:id`
- `POST /clients/:id/users`, `GET /clients/:id/users`
- `GET/POST /clients/:id/campaigns`, `GET/PATCH /campaigns/:id`
- `POST /campaigns/:id/contacts/upload` (multipart)
- `GET /campaigns/:id/contacts` (paginated, filterable)
- `POST /campaigns/:id/start`, `POST /campaigns/:id/pause`, `POST /campaigns/:id/stop`
- `POST /campaigns/:id/test-call` `{ phone, name? }`
- `GET /campaigns/:id/calls` (logs)
- `GET /calls/:id` (single attempt + events + recording)
- `GET /clients/:id/suppression`, `POST /clients/:id/suppression`
- `GET /campaigns/:id/automations`, `POST /campaigns/:id/automations`
- `GET /clients/:id/analytics`, `GET /campaigns/:id/analytics`
- **Webhooks (Plivo → us, no auth, validated by signature):**
  - `POST /webhooks/plivo/answer/:campaignId/:callAttemptId` — returns Plivo XML with `<Speak>` + `<GetDigits>`
  - `POST /webhooks/plivo/dtmf/:campaignId/:callAttemptId` — handles digit press, returns XML
  - `POST /webhooks/plivo/hangup/:campaignId/:callAttemptId`
  - `POST /webhooks/plivo/recording/:campaignId/:callAttemptId`
  - `POST /webhooks/plivo/fallback/:campaignId/:callAttemptId`

---

## 9. Integrations

- **Telephony:** Plivo Voice API. Requires `AUTH_ID`, `AUTH_TOKEN`, a verified `CALLER_ID`, and publicly reachable webhook URLs.
- **WhatsApp:** WhatsApp Business API (Cloud API) or BSP (Gupshup/Wati). Requires verified template messages for promotional follow-up.
- **SMS:** Plivo SMS or local DLT-registered SMS gateway (India). Templates must be DLT-approved.
- **Object storage:** S3 / Cloudflare R2 / MinIO for local dev.
- **Queue:** Redis (BullMQ) for outbound dispatch and retries.

---

## 10. Hindi script (default)

```
नमस्ते, मैं {{company_name}} से बोल रहा/रही हूँ।
यह एक संक्षिप्त ऑफर कॉल है।
अगर आप अभी सुनना चाहते हैं तो 1 दबाएँ।
अगर आप बाद में जानकारी लेना चाहते हैं तो 2 दबाएँ।
धन्यवाद।
```

Optional recording notice: `यह कॉल रिकॉर्ड की जा रही है।`

Script is editable per campaign with variants for formal/informal and male/female voice (Plivo `voice` parameter).

---

## 11. Non-functional requirements

- **Throughput:** sustain 30 concurrent calls per client out of the box; configurable.
- **Latency:** webhook ack < 500ms (return Plivo XML quickly; offload heavy work to workers).
- **Reliability:** at-least-once webhook processing with idempotency keys (`plivo_call_uuid` + event kind).
- **Security:** validate Plivo signatures on every webhook. JWT auth on all admin APIs. PII (phone, name) encrypted at rest is a v2 goal; at minimum, restrict access by role.
- **Auditability:** every state change on a Client, Campaign, AutomationRule, or SuppressionEntry produces an `AuditLog` row.
- **Compliance (India):** TRAI DND respect, recording disclosure in script, retention policy on recordings.

---

## 12. Milestones

- **M1 — Foundations (week 1):** monorepo, auth, Client + ClientUser CRUD, Postgres + Prisma migrations, docker-compose up.
- **M2 — Campaigns + contacts (week 2):** Campaign CRUD, CSV/Excel upload + dedupe + suppression, script preview.
- **M3 — Calling (week 3):** Plivo outbound, webhook handlers, DTMF capture, recording storage, test-call mode.
- **M4 — Automation (week 4):** WhatsApp/SMS/webhook dispatch worker, idempotency, retry policy, automation rule UI.
- **M5 — Dashboard + analytics (week 5):** call log, recording playback, analytics aggregations, CSV export.
- **M6 — Hardening (week 6):** RBAC, audit log, signature validation, error budgets, basic load test.

---

## 13. Acceptance criteria (MVP done)

- Super admin can create a client and invite a client admin.
- Client admin can create a campaign, upload 1000 contacts, dedupe, run a test call, launch the campaign.
- A real outbound call plays the Hindi script in `hi-IN` voice.
- Pressing `1` triggers a WhatsApp message; pressing `2` triggers an SMS (or webhook).
- No-response calls are retried per policy and never trigger automations.
- Recordings appear in the dashboard with a working playback URL.
- Analytics show accurate counts for attempted / answered / press 1 / press 2 / no-response / failed.
- Export CSV returns the call log for any filter.
- A second client created on the same system cannot see the first client's data.

---

## 14. Open questions

- SMS provider preference: Plivo SMS or a separate DLT-registered Indian gateway?
- WhatsApp BSP preference: Meta Cloud API direct vs Gupshup/Wati?
- Object storage choice for production: AWS S3 vs Cloudflare R2?
- Authentication: email/password only, or add Google OAuth in MVP?
- Billing model: per-call pass-through cost, or fixed platform fee per client?

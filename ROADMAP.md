# Roadmap

IVRFlow is an open-source outbound IVR campaign platform. This roadmap tracks what is built today and what we want contributors to help ship next.

## Status: Alpha / Developer Preview

The core architecture is in place. Production hardening, compliance tooling, and polish are active areas for contribution.

## MVP (core IVR campaigns)

| Area | Status | Notes |
|------|--------|-------|
| Multi-tenant clients & RBAC | Partial | Super admin + client roles; per-client enforcement needs hardening |
| Campaign CRUD & wizard UI | Built | Recorded IVR mode, DTMF follow-ups, quiet hours |
| Contact CSV/XLSX upload | Built | E.164 normalization, dedupe, suppression checks |
| Outbound calling (Plivo) | Built | Test call + campaign dispatch via BullMQ worker |
| Outbound calling (Twilio) | Built | Provider abstraction in `telephony.ts` |
| Plivo/Twilio webhooks | Built | Answer, DTMF, hangup, recording, fallback |
| DTMF → automation enqueue | Built | WhatsApp, SMS, webhook, save_response |
| Call recordings → S3/MinIO | Partial | Webhook handler exists; storage copy needs verification |
| Analytics dashboard | Partial | API + UI stubs; charts and exports in progress |
| OpenAI TTS script audio | Built | Campaign script preview and outbound playback |
| Live AI voice mode | Experimental | Behind `live_ai` call mode; not production-ready |

## Production hardening

- [ ] Enforce client-scoped RBAC on all routes
- [ ] Audit log on create/update/delete for sensitive entities
- [ ] Retry worker with campaign `retryPolicy`
- [ ] Quiet-hours scheduling with delayed BullMQ jobs (worker has basic support)
- [ ] Phone number masking everywhere in logs (helper added; expand coverage)
- [ ] Plivo/Twilio signature verification enabled in production
- [ ] Webhook idempotency tests
- [ ] CI coverage for critical paths (webhooks, phone normalize, automations)
- [ ] Deployment guides (Docker, Railway, Fly.io, AWS)

## India compliance & operations

- [ ] DND / suppression list import (TRAI formats)
- [ ] DLT template documentation for SMS
- [ ] WhatsApp template management docs
- [ ] Consent capture workflow documentation
- [ ] Campaign quiet-hours defaults for IST
- [ ] Cost estimation and billing export per client

## Integrations (contributors welcome)

- [ ] Additional telephony providers (Exotel, Knowlarity, Vonage)
- [ ] Gupshup / Wati WhatsApp BSP adapters
- [ ] Webhook signing for outbound automations
- [ ] CRM connectors (HubSpot, Zoho)

## AI voice experiments (non-MVP)

- [ ] Live AI call mode hardening
- [ ] Transcript storage and search
- [ ] ASR post-call summaries

## How to pick up work

1. Check [open issues](https://github.com/tarunsharma19/ivrflow/issues) labeled `good first issue` or `help wanted`.
2. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [ARCHITECTURE.md](ARCHITECTURE.md).
3. Comment on an issue before opening a PR so we avoid duplicate work.

If you are planning a large change, open a Discussion or issue first.

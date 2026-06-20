# Security Policy

## Supported versions

| Version | Supported |
|---------|-----------|
| 0.1.x   | Yes       |

## Reporting a vulnerability

**Please do not open public GitHub issues for security vulnerabilities.**

Email security reports to the repository maintainer (add your contact email before publishing the repo, or use GitHub private vulnerability reporting if enabled).

Include:

- Description of the issue and potential impact
- Steps to reproduce
- Affected components (API, worker, webhooks, dashboard)
- Suggested fix if you have one

We aim to acknowledge reports within 72 hours and will coordinate a fix and disclosure timeline with you.

## Secrets and credentials

- Never commit `.env`, API keys, JWT secrets, or telephony tokens
- Rotate credentials immediately if accidentally exposed
- Use `apps/api/.env.example` and `apps/web/.env.example` as templates only

## Production checklist

- Set a strong `JWT_SECRET`
- Enable Plivo/Twilio webhook signature verification
- Run the API behind HTTPS with a valid `PUBLIC_BASE_URL`
- Restrict database and Redis network access
- Mask phone numbers in logs (`maskPhoneE164`)
- Honor suppression lists and quiet hours before outbound dialing
- Comply with local telecom regulations (India: DND, DLT templates, consent)

## Dependency updates

We welcome PRs that bump dependencies with known CVEs. Include the advisory link and test results.

# Contributing to IVRFlow

Thank you for helping build open-source outbound IVR infrastructure for India-first teams.

## Ways to contribute

- Fix bugs and improve docs
- Add telephony or WhatsApp provider integrations
- Improve analytics, compliance tooling, and dashboard UX
- Write tests for webhooks, phone normalization, and automations
- Share deployment recipes and integration guides

## Getting started

```bash
git clone https://github.com/tarunsharma19/ivrflow.git
cd ivrflow
npm install
npm run docker:up
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
npm run db:migrate
npm run db:seed
npm run dev
# separate terminal
npm --workspace apps/api run worker
```

Seed login: `admin@ivrflow.local` / `changeme-super`

For Plivo/Twilio webhooks in local dev, expose the API with ngrok or cloudflared and set `PUBLIC_BASE_URL`.

## Development workflow

1. **Find or open an issue** — comment before starting large work
2. **Branch** — `feat/short-description`, `fix/short-description`, or `docs/short-description`
3. **Change** — keep PRs focused; follow existing TypeScript and Zod patterns
4. **Validate locally**
   ```bash
   npm run lint
   npm run build
   npm run test
   ```
5. **Open a PR** — fill out the PR template; link the issue

## Code conventions

- TypeScript strict mode; avoid `any` unless documented
- Shared types live in `packages/shared/src/index.ts` (`@ivrflow/shared`)
- Prisma schema is the data model source of truth — migrate after schema changes
- Validate route inputs with Zod (see `apps/api/src/routes/auth.ts`)
- Use `HttpError` from `apps/api/src/lib/error-handler.ts` for API errors
- Use `logger` from `apps/api/src/lib/logger.ts` — never `console.log` in `src/`
- Mask phone numbers in logs with `maskPhoneE164`
- Webhook handlers must ack quickly; heavy work goes on BullMQ queues

## Pull request checklist

- [ ] `npm run lint` passes
- [ ] `npm run build` passes
- [ ] `npm run test` passes (API tests at minimum)
- [ ] Env/example docs updated if new variables were added
- [ ] Prisma migration included if schema changed
- [ ] No secrets or real phone numbers in commits

## Issue labels

We use labels such as `good first issue`, `help wanted`, `docs`, `provider`, `frontend`, `backend`, `telephony`, `compliance`, `india`, `bug`, `security`, and `roadmap`.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). Be respectful and constructive.

## Security

Report vulnerabilities privately — see [SECURITY.md](SECURITY.md).

## Questions

Use [GitHub Discussions](https://github.com/YOUR_ORG/ivrflow/discussions) for questions, ideas, and show-and-tell.

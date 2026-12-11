# BriefReady frontend

The workspace supports local intake, Firebase sign-in, and private saved projects. See the [Phase 2 runbook](../docs/phase-2-local.md) for the backend and Firebase Emulator setup.

## Run locally

From this directory, run:

```sh
npm ci
npm run dev
```

The terminal prints the local URL. Build with `npm run build`. For browser checks, run `npx playwright install chromium` once, then `npm test`.

## Intake behavior

- `/` accepts the original client request, up to 20,000 characters, and up to three UTF-8 `.txt` files of 64 KB each. Attachments are editable as a list.
- `/review` displays the captured text with its whitespace and lets the freelancer return to editing. A direct visit without a draft shows how to open intake.
- Neighbourhood Market and Vendor directory conflict load sample source text and identify it as Demo Data.
- Zustand keeps the draft in memory during navigation. Refresh or tab closure resets it. Review stays local until you explicitly save a project.

## API handoff

The Phase 0 endpoint plan is in [the architecture report](../docs/phase-0-architecture.md). Intake currently captures `request` and an array of supporting documents with `name`, `text`, and byte `size`. The attachment key is only for local deduplication. The future API should allocate authoritative IDs, validate server-side limits, and preserve source text and its origin before creating an analysis job. Demo sample labels are presentation metadata. FastAPI and Firebase handle authentication and saved projects. Live analysis belongs to later phases.

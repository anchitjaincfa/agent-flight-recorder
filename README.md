# AI Agent Flight Recorder

A Vercel-ready Next.js project implementing the Ideabrowser idea:
"A black box flight recorder for AI agents".

## What this builds

- Runtime event capture for agent plans and actions
- Policy evaluation at ingestion time
  - session-level budget and duration ceilings
  - per-action duration budgets
  - allowed tool allowlist
  - intent-path checks
  - warning/block signals
- Kill switch at session/global scope
- Hash-chain event immutability trail
- Rewind-like frame inspection via frame selector
- Engineer view for live controls and policy tuning
- CFO view for audit-focused reporting

## Run locally

```bash
git clone <repo>
cd <repo>
npm install
npm run dev
```

Open `http://localhost:3000`.

## API surface

- `POST /api/sessions` create a session
- `GET /api/sessions` list sessions
- `GET /api/events?sessionId=...` list event frames
- `POST /api/events` ingest event frames
- `POST /api/demo` generate deterministic demo traces
- `POST /api/kill` kill/release sessions or global kill switch
- `GET /api/sessions/[sessionId]` get detailed session + frames
- `PATCH /api/sessions/[sessionId]` complete/release/update policy
- `GET /api/report/[sessionId]` audit report JSON

## Deployment

1. Push this repo to GitHub.
2. Import the repository into Vercel and keep defaults.
3. Deploy. Vercel will detect Next.js and provision automatically.

## SDK usage

The repo includes `lib/flightRecorder.ts` for a simple sidecar-style wrapper.

```ts
import { AgentFlightRecorder } from '@/lib/flightRecorder';

const recorder = new AgentFlightRecorder({
  endpoint: 'https://your-app.vercel.app',
  agentName: 'billing-auditor',
  intent: 'billing reconciliation workflow',
});

await recorder.plan('Reconcile last 24h billing deltas');
const total = await recorder.runAction('search ledger records', async () => {
  // your action code
}, { tool: 'web.fetch', spendUsd: 0.41 });
```

## Notes

This is a first implementation for a working MVP. The storage is in-memory so it is best for demos and single-instance tests. For production deployments with strict retention and compliance, wire in Postgres/Supabase/Redis and add signed audit exports.

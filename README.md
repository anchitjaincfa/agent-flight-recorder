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
- `POST /api/events` ingest event frames (single object or array); single-item
  requests get back `{ envelope: { event, decision, session }, blocked }`,
  batch requests get `{ envelopes: [...], blocked }`
- `POST /api/precheck` dry-run policy evaluation for a would-be action —
  returns `{ decision, policy }` without recording anything or spending any
  budget. This is what lets the SDK block an action before it runs.
- `POST /api/demo` generate deterministic demo traces
- `POST /api/kill` kill/release sessions or global kill switch
- `GET /api/sessions/[sessionId]` get detailed session + frames
- `PATCH /api/sessions/[sessionId]` complete/release/update policy
- `GET /api/report/[sessionId]` audit report JSON

## Securing writes

By default every endpoint above is open (fine for local demos). Set
`FLIGHT_RECORDER_API_KEY` in the deployment environment to require a matching
`x-api-key` header on every mutating request (kill switch, policy updates,
event ingestion, session lifecycle). `AgentFlightRecorder` accepts an `apiKey`
config option; the UI reads `NEXT_PUBLIC_FLIGHT_RECORDER_API_KEY` at build
time and attaches it automatically. Without this, anyone who can reach the
deployed URL can flip the global kill switch or release a killed session.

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

`runAction()` calls `POST /api/precheck` before invoking your function. If the
action would be blocked (disallowed tool, kill switch active, budget already
exhausted, intent off the declared path), it throws immediately and your
function never runs. If the session's `maxActionDurationMs` is set, the call
also races against that timeout. Duration/spend overages that can only be
known once the action has actually run are still caught immediately
afterward, as a safety net.

## Notes

This is a first implementation for a working MVP. The storage is in-memory so it is best for demos and single-instance tests. For production deployments with strict retention and compliance, wire in Postgres/Supabase/Redis and add signed audit exports.

## Fixed in this review (2026-08-04)

- `POST /api/events` returned `{ events, blocked }` with no `decision` field,
  so `AgentFlightRecorder.runAction()` crashed reading `response.decision.severity`
  on every call — the blocking/kill-switch behavior never actually ran. Fixed
  the response contract and added `/api/precheck` so blocking now happens
  *before* an action's side effects, not just after.
- `killSession()`'s own audit-log entry re-ran policy evaluation, saw the
  session was already `killed`, and overwrote the status back to `blocked` —
  killing a session immediately undid itself. System/audit events now bypass
  policy evaluation entirely.
- A session that hit a policy block could never recover to `running`; fixed
  so compliant follow-up actions clear a `blocked` status (a `killed` status
  still requires an explicit release).
- The demo route used a tool (`file.write`) that wasn't in its own session's
  allowlist, producing an unintended second blocked frame.
- `PATCH /api/sessions/[sessionId]` with `action: 'complete'` on an unknown
  session returned 200 with a null session instead of 404.
- Every route now returns 400 on malformed/missing JSON bodies instead of an
  unhandled 500.
- Added an optional `FLIGHT_RECORDER_API_KEY` gate on all mutating endpoints
  (previously anyone with the URL could flip the global kill switch).
- Added `.eslintrc.json` + `eslint`/`eslint-config-next` so `npm run lint`
  (already wired into `package.json`) has something to run against, and a
  GitHub Actions CI workflow (`.github/workflows/ci.yml`) that runs
  typecheck, lint, and build on every push.

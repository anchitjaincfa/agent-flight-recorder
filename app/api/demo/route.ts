import { NextRequest, NextResponse } from 'next/server';
import { createSession, getSession, recordEvent, getSessions } from '@/lib/store';
import { requireApiKey } from '@/lib/auth';

function simulateSpend(base: number, factor = 1): number {
  return Number((Math.random() * base * factor).toFixed(2));
}

export async function POST(request: NextRequest) {
  const unauthorized = requireApiKey(request);
  if (unauthorized) return unauthorized;

  // Demo can legitimately be called with no body at all (the "Run demo"
  // button does send one, but curl/SDK callers may not) -- fall back to {}
  // instead of letting an empty/absent body 500 the request.
  const rawBody = await request.text();
  let body: { sessionId?: string; includeViolation?: boolean } = {};
  if (rawBody.trim().length > 0) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 });
    }
  }

  let session = body.sessionId ? getSession(body.sessionId) : null;

  if (!session) {
    session = createSession({
      agentName: 'demo-agent',
      intent: 'support escalation workflow',
      ownerEmail: 'founder@demo.local',
      policy: {
        maxSpendUsd: 12,
        maxSessionDurationMs: 15000,
        // Must cover every tool the frames below use, or a legitimate step
        // gets blocked "by accident" alongside the one intentional
        // violation -- 'file.write' was previously missing here, which
        // meant the demo silently produced two blocked frames instead of
        // the one the UI copy promises.
        allowedTools: ['web.fetch', 'db.query', 'mail.send', 'file.read', 'file.write'],
      },
    });
  }

  const frames = [
    {
      category: 'plan',
      action: 'ingest ticket context',
      tool: 'file.read',
      durationMs: 420,
      spendUsd: simulateSpend(0.4),
      detail: { note: 'Customer ticket pulled from CRM' },
    },
    {
      category: 'action',
      action: 'fetch related documentation',
      tool: 'web.fetch',
      durationMs: 610,
      spendUsd: simulateSpend(1.2),
      detail: { source: 'internal docs', status: 'ok' },
    },
    {
      category: 'action',
      action: 'write temporary artifact',
      tool: 'file.write',
      durationMs: 180,
      spendUsd: simulateSpend(0.3),
      detail: { file: '/tmp/draft.md' },
    },
    {
      category: 'action',
      action: 'notify customer',
      tool: 'mail.send',
      durationMs: 130,
      spendUsd: simulateSpend(0.8),
      detail: { channel: 'email' },
    },
  ] as const;

  for (const frame of frames) {
    recordEvent({
      sessionId: session.id,
      agentName: session.agentName,
      intent: session.intent,
      category: frame.category as any,
      action: frame.action,
      tool: frame.tool,
      durationMs: frame.durationMs,
      spendUsd: frame.spendUsd,
      detail: frame.detail,
    });
  }

  if (body.includeViolation !== false) {
    recordEvent({
      sessionId: session.id,
      agentName: session.agentName,
      intent: session.intent,
      category: 'action',
      action: 'bulk delete suspicious records',
      tool: 'db.delete',
      durationMs: 5200,
      spendUsd: simulateSpend(8, 4),
      detail: { reason: 'auto cleanup job' },
    });
  }

  const sessions = getSessions();
  return NextResponse.json({
    session,
    totalSessions: sessions.length,
    note: body.includeViolation !== false ? 'Includes one policy violation for demo visibility.' : 'No intentional policy violation added.',
  });
}

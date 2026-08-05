import { NextRequest, NextResponse } from 'next/server';
import { createSession, getSession, recordEvent, getSessions } from '@/lib/store';

function simulateSpend(base: number, factor = 1): number {
  return Number((Math.random() * base * factor).toFixed(2));
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    sessionId?: string;
    includeViolation?: boolean;
  };

  let session = body.sessionId ? getSession(body.sessionId) : null;

  if (!session) {
    session = createSession({
      agentName: 'demo-agent',
      intent: 'support escalation workflow',
      ownerEmail: 'founder@demo.local',
      policy: {
        maxSpendUsd: 12,
        maxSessionDurationMs: 15000,
        allowedTools: ['web.fetch', 'db.query', 'mail.send', 'file.read'],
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

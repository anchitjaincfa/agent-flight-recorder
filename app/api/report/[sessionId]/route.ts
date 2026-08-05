import { NextRequest, NextResponse } from 'next/server';
import { getSessionSummary } from '@/lib/store';

export async function GET(
  _request: NextRequest,
  { params }: { params: { sessionId: string } },
) {
  const summary = getSessionSummary(params.sessionId);
  if (!summary) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }

  const { session, events } = summary;

  const blockedEvents = events.filter((event) => event.severity === 'blocked').length;
  const warningEvents = events.filter((event) => event.severity === 'warning').length;

  const report = {
    generatedAt: new Date().toISOString(),
    sessionId: session.id,
    agentName: session.agentName,
    intent: session.intent,
    ownerEmail: session.ownerEmail,
    status: session.status,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    cumulativeSpendUsd: session.cumulativeSpendUsd,
    cumulativeDurationMs: session.cumulativeDurationMs,
    totalEvents: session.totalEvents,
    blockedEvents,
    warningEvents,
    policy: session.policy,
    auditDigest: summary.auditDigest,
    riskScore: summary.riskScore,
    events: events.map((event) => ({
      frame: event.sequence,
      at: event.createdAt,
      severity: event.severity,
      action: event.action,
      tool: event.tool,
      spendUsd: event.spendUsd,
      durationMs: event.durationMs,
      reasons: (event.detail.reasons as string[]) ?? [],
      frameHash: event.hash,
      previousHash: event.prevHash,
    })),
  };

  return NextResponse.json(report);
}

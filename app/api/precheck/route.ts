import { NextRequest, NextResponse } from 'next/server';
import { getSession, previewDecision } from '@/lib/store';
import { readJsonBody, requireApiKey } from '@/lib/auth';
import { EventCategory } from '@/lib/types';

/**
 * Dry-run policy check: evaluates whether an action WOULD be blocked,
 * without recording an event or touching cumulative spend/duration.
 *
 * This is what lets AgentFlightRecorder.runAction() refuse to even start an
 * agent action (disallowed tool, kill switch active, budget already blown)
 * instead of only detecting the violation after the action's side effects
 * have already happened.
 */
export async function POST(request: NextRequest) {
  const unauthorized = requireApiKey(request);
  if (unauthorized) return unauthorized;

  const parsed = await readJsonBody<{
    sessionId?: string;
    category?: EventCategory;
    action?: string;
    tool?: string;
    durationMs?: number;
    spendUsd?: number;
  }>(request);
  if ('error' in parsed) return parsed.error;
  const body = parsed.body;

  if (!body.sessionId) {
    return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
  }

  const session = getSession(body.sessionId);
  if (!session) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }

  const decision = previewDecision(session, {
    category: body.category ?? 'action',
    action: body.action ?? 'precheck',
    tool: body.tool,
    durationMs: body.durationMs,
    spendUsd: body.spendUsd,
  });

  return NextResponse.json({ decision, policy: session.policy });
}

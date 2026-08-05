import { NextRequest, NextResponse } from 'next/server';
import {
  completeSession,
  getSessionSummary,
  releaseSession,
  updateSessionPolicy,
} from '@/lib/store';
import { FlightPolicyUpdate } from '@/lib/types';
import { readJsonBody, requireApiKey } from '@/lib/auth';

export async function GET(_request: NextRequest, { params }: { params: { sessionId: string } }) {
  const summary = getSessionSummary(params.sessionId);
  if (!summary) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }
  return NextResponse.json(summary);
}

export async function PATCH(request: NextRequest, { params }: { params: { sessionId: string } }) {
  const unauthorized = requireApiKey(request);
  if (unauthorized) return unauthorized;

  const parsed = await readJsonBody<{
    action?: 'complete' | 'release';
    policy?: FlightPolicyUpdate;
  }>(request);
  if ('error' in parsed) return parsed.error;
  const body = parsed.body;

  const { sessionId } = params;

  if (body.action === 'complete') {
    const session = completeSession(sessionId);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }
    return NextResponse.json({ session });
  }

  if (body.action === 'release') {
    const session = releaseSession(sessionId);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }
    return NextResponse.json({ session });
  }

  if (body.policy) {
    const session = updateSessionPolicy(sessionId, body.policy);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }
    return NextResponse.json({ session });
  }

  return NextResponse.json({ error: 'No-op update request' }, { status: 400 });
}

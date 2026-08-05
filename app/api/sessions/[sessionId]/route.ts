import { NextRequest, NextResponse } from 'next/server';
import {
  completeSession,
  getSessionSummary,
  releaseSession,
  updateSessionPolicy,
} from '@/lib/store';
import { FlightPolicyUpdate } from '@/lib/types';

export async function GET(_request: NextRequest, { params }: { params: { sessionId: string } }) {
  const summary = getSessionSummary(params.sessionId);
  if (!summary) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }
  return NextResponse.json(summary);
}

export async function PATCH(request: NextRequest, { params }: { params: { sessionId: string } }) {
  const body = (await request.json()) as {
    action?: 'complete' | 'release';
    policy?: FlightPolicyUpdate;
  };

  const { sessionId } = params;

  if (body.action === 'complete') {
    const session = completeSession(sessionId);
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

import { NextRequest, NextResponse } from 'next/server';
import {
  createSession,
  getSessions,
  updateSessionPolicy,
} from '@/lib/store';
import { FlightPolicyUpdate } from '@/lib/types';

export async function GET() {
  const sessions = getSessions();
  return NextResponse.json({ sessions });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    agentName?: string;
    intent?: string;
    ownerEmail?: string;
    policy?: FlightPolicyUpdate;
    labels?: string[];
  };

  const session = createSession({
    agentName: body.agentName ?? 'default-agent',
    intent: body.intent ?? 'general',
    ownerEmail: body.ownerEmail,
    policy: body.policy,
    labels: body.labels,
  });

  return NextResponse.json({ session });
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json()) as {
    sessionId: string;
    policy: FlightPolicyUpdate;
  };

  if (!body.sessionId) {
    return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
  }

  const session = updateSessionPolicy(body.sessionId, body.policy);
  if (!session) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }

  return NextResponse.json({ session });
}

import { NextRequest, NextResponse } from 'next/server';
import {
  createSession,
  getSessions,
  updateSessionPolicy,
} from '@/lib/store';
import { FlightPolicyUpdate } from '@/lib/types';
import { readJsonBody, requireApiKey } from '@/lib/auth';

export async function GET() {
  const sessions = getSessions();
  return NextResponse.json({ sessions });
}

export async function POST(request: NextRequest) {
  const unauthorized = requireApiKey(request);
  if (unauthorized) return unauthorized;

  const parsed = await readJsonBody<{
    agentName?: string;
    intent?: string;
    ownerEmail?: string;
    policy?: FlightPolicyUpdate;
    labels?: string[];
  }>(request);
  if ('error' in parsed) return parsed.error;
  const body = parsed.body;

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
  const unauthorized = requireApiKey(request);
  if (unauthorized) return unauthorized;

  const parsed = await readJsonBody<{
    sessionId?: string;
    policy?: FlightPolicyUpdate;
  }>(request);
  if ('error' in parsed) return parsed.error;
  const body = parsed.body;

  if (!body.sessionId) {
    return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
  }

  const session = updateSessionPolicy(body.sessionId, body.policy ?? {});
  if (!session) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }

  return NextResponse.json({ session });
}

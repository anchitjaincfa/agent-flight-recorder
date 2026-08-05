import { NextRequest, NextResponse } from 'next/server';
import { killSession, setGlobalKill, releaseSession } from '@/lib/store';
import { readJsonBody, requireApiKey } from '@/lib/auth';

export async function POST(request: NextRequest) {
  const unauthorized = requireApiKey(request);
  if (unauthorized) return unauthorized;

  const parsed = await readJsonBody<{
    scope?: 'session' | 'global';
    sessionId?: string;
    active?: boolean;
    reason?: string;
  }>(request);
  if ('error' in parsed) return parsed.error;
  const body = parsed.body;

  if (body.scope === 'global') {
    const state = setGlobalKill(Boolean(body.active));
    return NextResponse.json({ scope: 'global', active: state });
  }

  if (!body.sessionId) {
    return NextResponse.json({ error: 'sessionId is required for session-level kills' }, { status: 400 });
  }

  if (body.active === false) {
    const session = releaseSession(body.sessionId);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }
    return NextResponse.json({ session });
  }

  const session = killSession(body.sessionId, body.reason ?? 'manual override');
  if (!session) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }

  return NextResponse.json({ session });
}

import { NextRequest, NextResponse } from 'next/server';
import { EventRequest } from '@/lib/types';
import { getEventsPaged, recordEvent, getSessions } from '@/lib/store';
import { readJsonBody, requireApiKey } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get('sessionId');
  const limit = Number(searchParams.get('limit') ?? '200');

  if (!sessionId) {
    const sessions = getSessions();
    return NextResponse.json({ sessions, events: sessions.flatMap((s) => getEventsPaged(s.id, 3)) });
  }

  return NextResponse.json({
    events: getEventsPaged(sessionId, Number.isFinite(limit) ? limit : 200),
  });
}

export async function POST(request: NextRequest) {
  const unauthorized = requireApiKey(request);
  if (unauthorized) return unauthorized;

  const parsed = await readJsonBody<EventRequest | EventRequest[]>(request);
  if ('error' in parsed) return parsed.error;
  const payload = parsed.body;

  const isBatch = Array.isArray(payload);
  const items = isBatch ? payload : [payload];

  const envelopes = items
    .map((item) => recordEvent(item))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (!envelopes.length) {
    return NextResponse.json({ error: 'No events recorded' }, { status: 400 });
  }

  const blocked = envelopes.some((entry) => entry.decision.severity === 'blocked');

  // Single-item requests (the common case -- this is what the
  // AgentFlightRecorder SDK sends) get back a single `envelope` matching the
  // shared EventEnvelope shape ({ event, decision, session }) so the SDK can
  // read `envelope.decision.severity` directly. Batch requests get the plural
  // `envelopes` form. Previously this always returned `{ events, blocked }`
  // with no `decision` field at all, which meant `AgentFlightRecorder.runAction()`
  // crashed on `response.decision.severity` (undefined) on every call --
  // the kill-switch/blocking behavior never actually ran.
  if (isBatch) {
    return NextResponse.json({ envelopes, blocked }, { status: blocked ? 409 : 200 });
  }
  return NextResponse.json({ envelope: envelopes[0], blocked }, { status: blocked ? 409 : 200 });
}

import { NextRequest, NextResponse } from 'next/server';
import { EventRequest } from '@/lib/types';
import { getEventsPaged, recordEvent, getSessions } from '@/lib/store';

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
  const payload = (await request.json()) as EventRequest | EventRequest[];
  const items = Array.isArray(payload) ? payload : [payload];

  const envelopes = items
    .map((item) => recordEvent(item))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  if (!envelopes.length) {
    return NextResponse.json({ error: 'No events recorded' }, { status: 400 });
  }

  const blocked = envelopes.some((entry) => entry.decision.severity === 'blocked');
  return NextResponse.json({ events: envelopes.map((entry) => entry.event), blocked }, { status: blocked ? 409 : 200 });
}

import { NextRequest, NextResponse } from 'next/server';

/**
 * Optional shared-secret gate for mutating endpoints (kill switch, policy
 * updates, event ingestion). Disabled by default so the demo keeps working
 * with zero setup -- set FLIGHT_RECORDER_API_KEY in the deployment env to
 * require every write to carry a matching `x-api-key` header.
 *
 * Without this, anyone who can reach the deployed URL could flip the global
 * kill switch or release a killed session, which defeats the point of a
 * governance/audit tool.
 */
export function requireApiKey(request: NextRequest): NextResponse | null {
  const required = process.env.FLIGHT_RECORDER_API_KEY;
  if (!required) return null;

  const provided = request.headers.get('x-api-key');
  if (provided !== required) {
    return NextResponse.json(
      { error: 'Unauthorized: missing or invalid x-api-key header' },
      { status: 401 },
    );
  }
  return null;
}

export async function readJsonBody<T>(request: NextRequest): Promise<{ body: T } | { error: NextResponse }> {
  try {
    const body = (await request.json()) as T;
    return { body };
  } catch {
    return {
      error: NextResponse.json({ error: 'Request body must be valid JSON' }, { status: 400 }),
    };
  }
}

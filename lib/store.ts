import crypto from 'node:crypto';
import { nanoid } from 'nanoid';
import {
  EventEnvelope,
  EventFrame,
  Evaluation,
  EventRequest,
  FlightPolicyUpdate,
  SessionPolicy,
  SessionRecord,
  SessionSummary,
} from './types';

const GENESIS_HASH =
  'agent-flight-recorder::v1::'+
  crypto.createHash('sha256').update('agent-flight-recorder').digest('hex');

const defaultPolicy: SessionPolicy = {
  maxSessionDurationMs: 5 * 60 * 1000,
  maxSpendUsd: 20,
  maxActionDurationMs: 5 * 1000,
  allowedTools: ['web.fetch', 'db.query', 'mail.send', 'tickets.create', 'file.read', 'memory.write'],
  strictPaths: ['agent', 'workflow', 'support'],
  warningRatioThreshold: 0.35,
};

interface SessionStore {
  sessions: Map<string, SessionRecord>;
  events: Map<string, EventFrame[]>;
  kills: Set<string>;
}

let globalKill = false;

const store: SessionStore = {
  sessions: new Map(),
  events: new Map(),
  kills: new Set(),
};

function nowIso(): string {
  return new Date().toISOString();
}

function normalizePolicy(update: FlightPolicyUpdate = {}): SessionPolicy {
  return {
    ...defaultPolicy,
    ...Object.fromEntries(
      Object.entries(update).filter(([, value]) => value !== undefined),
    ),
  };
}

function hashEvent(frame: Omit<EventFrame, 'hash' | 'prevHash'>, prevHash: string): string {
  const payload = `${prevHash}|${frame.sessionId}|${frame.sequence}|${frame.category}|${frame.severity}|${frame.action}|${frame.tool ?? 'na'}|${frame.createdAt}|${JSON.stringify(frame.detail)}`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function riskFromReasons(reasons: string[]): number {
  const critical = reasons.filter((reason) => reason.startsWith('BLOCK')).length;
  const warning = reasons.filter((reason) => reason.startsWith('WARN')).length;
  return Math.min(100, critical * 50 + warning * 12);
}

function getWarningRatio(session: SessionRecord): number {
  if (session.totalEvents === 0) return 0;
  return session.warningCount / session.totalEvents;
}

/**
 * Evaluates a would-be event against the session's policy WITHOUT recording
 * anything or mutating session state. Used both by recordEvent() (which then
 * commits the outcome) and by the standalone precheck endpoint, which lets an
 * agent ask "would this be blocked?" before it actually does the work.
 */
function evaluateSessionFrame(
  session: SessionRecord,
  request: Pick<EventRequest, 'category' | 'action' | 'tool' | 'durationMs' | 'spendUsd'>,
): { severity: 'ok' | 'warning' | 'blocked'; reasons: string[] } {
  const reasons: string[] = [];
  let severity: 'ok' | 'warning' | 'blocked' = 'ok';

  const spend = (request.spendUsd ?? 0) + session.cumulativeSpendUsd;
  const duration = (request.durationMs ?? 0) + session.cumulativeDurationMs;

  if (globalKill) {
    reasons.push('BLOCK: global kill switch active by admin');
    return { severity: 'blocked', reasons };
  }

  if (store.kills.has(session.id) || session.status === 'killed') {
    reasons.push('BLOCK: session kill switch activated');
    return { severity: 'blocked', reasons };
  }

  if (duration > session.policy.maxSessionDurationMs) {
    reasons.push('BLOCK: cumulative session duration exceeded policy limit');
    severity = 'blocked';
  }

  if (spend > session.policy.maxSpendUsd) {
    reasons.push('BLOCK: cumulative spend exceeded policy limit');
    severity = 'blocked';
  }

  const action = (request.action || '').toLowerCase();
  const intent = (session.intent || '').toLowerCase();
  const inIntentPath = session.policy.strictPaths.some((path) => intent.includes(path));

  if (!inIntentPath && session.policy.strictPaths.length > 0) {
    reasons.push('WARN: intent appears outside declared policy path');
    severity = severity === 'ok' ? 'warning' : severity;
  }

  if (request.tool) {
    const allowed = session.policy.allowedTools.includes(request.tool);
    if (!allowed) {
      reasons.push(`BLOCK: action tool '${request.tool}' not in allowed tool set`);
      severity = 'blocked';
    }
  }

  if (request.category === 'action' && request.durationMs && request.durationMs > session.policy.maxActionDurationMs) {
    reasons.push('WARN: single action took unusually long');
    severity = severity === 'ok' ? 'warning' : severity;
  }

  if (severity === 'ok') {
    const warningRatio = getWarningRatio(session);
    if (warningRatio > session.policy.warningRatioThreshold) {
      reasons.push('WARN: warning ratio elevated above policy threshold');
      severity = 'warning';
    }
  }

  if (action.includes('delete') || action.includes('wipe') || action.includes('drop')) {
    reasons.push('WARN: destructive action pattern detected');
    severity = severity === 'blocked' ? 'blocked' : 'warning';
  }

  return { severity, reasons: reasons.length ? reasons : ['OK: behavior matched policy'] };
}

export function setGlobalKill(active: boolean): boolean {
  globalKill = active;
  return globalKill;
}

export function isGlobalKill(): boolean {
  return globalKill;
}

export function createSession({
  agentName,
  intent,
  ownerEmail,
  policy,
  labels,
}: {
  agentName: string;
  intent: string;
  ownerEmail?: string;
  policy?: FlightPolicyUpdate;
  labels?: string[];
}): SessionRecord {
  const id = nanoid(12);
  const session: SessionRecord = {
    id,
    agentName,
    intent,
    ownerEmail: ownerEmail ?? null,
    status: 'running',
    startedAt: nowIso(),
    updatedAt: nowIso(),
    endedAt: null,
    policy: normalizePolicy(policy),
    cumulativeSpendUsd: 0,
    cumulativeDurationMs: 0,
    totalEvents: 0,
    warningCount: 0,
    killReason: null,
    labels: labels ?? [],
  };

  store.sessions.set(id, session);
  store.events.set(id, []);
  return session;
}

export function getSession(id: string): SessionRecord | null {
  return store.sessions.get(id) ?? null;
}

export function getSessions(): SessionRecord[] {
  return Array.from(store.sessions.values()).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function updateSessionPolicy(sessionId: string, policy: FlightPolicyUpdate): SessionRecord | null {
  const session = store.sessions.get(sessionId);
  if (!session) return null;

  session.policy = normalizePolicy({ ...session.policy, ...policy });
  session.updatedAt = nowIso();
  return session;
}

/**
 * Dry-run policy evaluation: tells a caller what WOULD happen to an action
 * without recording an event or touching cumulative spend/duration. This is
 * what lets the SDK block an action before it runs instead of only after.
 */
export function previewDecision(
  session: SessionRecord,
  request: Pick<EventRequest, 'category' | 'action' | 'tool' | 'durationMs' | 'spendUsd'>,
): Evaluation {
  const decision = evaluateSessionFrame(session, request);
  return {
    severity: decision.severity,
    reasons: decision.reasons,
    warningScore: riskFromReasons(decision.reasons),
  };
}

function appendSystemEvent(session: SessionRecord, action: string, detail: Record<string, unknown>) {
  const events = store.events.get(session.id) ?? [];
  const sequence = events.length + 1;
  const prevHash = events.at(-1)?.hash ?? GENESIS_HASH;
  const frame: Omit<EventFrame, 'hash' | 'prevHash'> = {
    id: nanoid(12),
    sessionId: session.id,
    agentName: session.agentName,
    category: 'system',
    severity: 'ok',
    createdAt: nowIso(),
    sequence,
    detail: { ...detail, reasons: ['OK: system event'] },
    action,
    durationMs: 0,
    spendUsd: 0,
    durationMsDelta: 0,
    spendUsdDelta: 0,
  };
  const hash = hashEvent(frame, prevHash);
  const event: EventFrame = { ...frame, prevHash, hash };
  events.push(event);
  store.events.set(session.id, events.slice(-5000));
  session.totalEvents = events.length;
  session.updatedAt = nowIso();
  return event;
}

export function killSession(sessionId: string, reason = 'manual stop') {
  const session = store.sessions.get(sessionId);
  if (!session) return null;
  session.status = 'killed';
  session.killReason = reason;
  session.endedAt = nowIso();
  session.updatedAt = nowIso();
  store.kills.add(sessionId);
  // System/audit log entries are metadata about the recorder itself, not an
  // agent action, so they bypass policy evaluation entirely (see
  // appendSystemEvent). Previously this went through recordEvent(), which
  // re-ran policy evaluation, saw the status was already 'killed', decided
  // the event itself was "blocked", and then overwrote session.status back
  // to 'blocked' -- silently undoing the kill it had just performed.
  appendSystemEvent(session, 'kill switch engaged', { reason });
  return session;
}

export function releaseSession(sessionId: string) {
  const session = store.sessions.get(sessionId);
  if (!session) return null;
  session.status = 'running';
  session.killReason = null;
  session.updatedAt = nowIso();
  store.kills.delete(sessionId);
  appendSystemEvent(session, 'kill switch released', {});
  return session;
}

export function completeSession(sessionId: string) {
  const session = store.sessions.get(sessionId);
  if (!session) return null;
  session.status = 'completed';
  session.endedAt = nowIso();
  session.updatedAt = nowIso();
  return session;
}

export function recordEvent(sessionIdOrReq: string | EventRequest, eventInput?: EventRequest): EventEnvelope | null {
  let session: SessionRecord | null = null;
  let input: EventRequest;

  if (typeof sessionIdOrReq === 'string') {
    const sessionId = sessionIdOrReq;
    session = store.sessions.get(sessionId) ?? null;
    if (!session || !eventInput) return null;
    input = {
      sessionId,
      agentName: eventInput.agentName,
      intent: eventInput.intent,
      category: eventInput.category,
      action: eventInput.action,
      tool: eventInput.tool,
      durationMs: eventInput.durationMs,
      spendUsd: eventInput.spendUsd,
      detail: eventInput.detail,
      ownerEmail: eventInput.ownerEmail,
    };
  } else {
    input = sessionIdOrReq;
    if (!input.sessionId) {
      const created = createSession({
        agentName: input.agentName,
        intent: input.intent,
        ownerEmail: input.ownerEmail,
      });
      input.sessionId = created.id;
    }
    session = store.sessions.get(input.sessionId) ?? null;
    if (!session) return null;
  }

  // System events are recorder-internal bookkeeping (kill/release notices,
  // etc.), not agent behavior -- they never go through policy evaluation and
  // never flip session.status. Use appendSystemEvent()/killSession() for those.
  if (input.category === 'system') {
    const event = appendSystemEvent(session, input.action, { ...(input.detail ?? {}), request: input });
    return {
      event,
      decision: { severity: 'ok', reasons: ['OK: system event'], warningScore: 0 },
      session,
    };
  }

  const decision = evaluateSessionFrame(session, input);

  const events = store.events.get(session.id) ?? [];
  const sequence = events.length + 1;
  const prevHash = events.at(-1)?.hash ?? GENESIS_HASH;

  const durationMs = Number(input.durationMs ?? 0);
  const spendUsd = Number(input.spendUsd ?? 0);

  session.cumulativeDurationMs += durationMs;
  session.cumulativeSpendUsd += spendUsd;

  const frame: Omit<EventFrame, 'hash' | 'prevHash'> = {
    id: nanoid(12),
    sessionId: session.id,
    agentName: input.agentName,
    category: input.category,
    severity: decision.severity,
    createdAt: nowIso(),
    sequence,
    detail: {
      ...(input.detail ?? {}),
      reasons: decision.reasons,
      request: input,
    },
    action: input.action,
    tool: input.tool,
    durationMs,
    spendUsd,
    durationMsDelta: durationMs,
    spendUsdDelta: spendUsd,
  };

  const hash = hashEvent(frame, prevHash);
  const event: EventFrame = { ...frame, prevHash, hash };

  if (decision.severity === 'warning') {
    session.warningCount += 1;
  }

  // 'killed' is a terminal, explicitly-released status -- a policy block on
  // one action must never downgrade it back to 'blocked'. Conversely, a
  // session that was merely 'blocked' (e.g. a transient policy hit) should
  // recover to 'running' once behavior is compliant again, instead of being
  // stuck 'blocked' forever with no path back except a full kill+release.
  if (decision.severity === 'blocked') {
    if (session.status !== 'killed') {
      session.status = 'blocked';
      session.killReason = 'policy block triggered';
    }
  } else if (session.status === 'blocked') {
    session.status = 'running';
    session.killReason = null;
  }

  session.totalEvents = events.length + 1;
  session.updatedAt = nowIso();

  events.push(event);
  store.events.set(session.id, events.slice(-5000));

  return {
    event,
    decision: {
      severity: decision.severity,
      reasons: decision.reasons,
      warningScore: riskFromReasons(decision.reasons),
    },
    session,
  };
}

export function getEvents(sessionId: string): EventFrame[] {
  return [...(store.events.get(sessionId) ?? [])];
}

export function getEventsPaged(sessionId: string, limit = 200): EventFrame[] {
  const events = store.events.get(sessionId) ?? [];
  return events.slice(-limit);
}

export function rewindSession(sessionId: string, frameIndex: number): { event: EventFrame | null; before: EventFrame[]; after: EventFrame[] } {
  const events = store.events.get(sessionId) ?? [];
  if (!events.length) {
    return { event: null, before: [], after: [] };
  }

  const safeIndex = Math.max(0, Math.min(frameIndex, events.length - 1));
  return {
    event: events[safeIndex],
    before: events.slice(0, safeIndex),
    after: events.slice(safeIndex + 1),
  };
}

export function getSessionSummary(sessionId: string): SessionSummary | null {
  const session = store.sessions.get(sessionId);
  if (!session) return null;
  const events = store.events.get(sessionId) ?? [];
  const blockedEvents = events.filter((e) => e.severity === 'blocked').length;
  const warningEvents = events.filter((e) => e.severity === 'warning').length;
  const auditDigest = events.at(-1)?.hash ?? GENESIS_HASH;
  const riskScore = Math.max(0, Math.min(100, (blockedEvents * 45) + (warningEvents * 10) + getWarningRatio(session) * 100));

  return {
    session,
    events,
    auditDigest,
    riskScore,
  };
}

export function clearStore() {
  store.sessions.clear();
  store.events.clear();
  store.kills.clear();
  globalKill = false;
}

export type EventCategory = 'plan' | 'action' | 'system' | 'alert';

export type EventSeverity = 'ok' | 'warning' | 'blocked';

export type SessionStatus = 'running' | 'blocked' | 'killed' | 'completed';

export interface SessionPolicy {
  maxSessionDurationMs: number;
  maxSpendUsd: number;
  maxActionDurationMs: number;
  allowedTools: string[];
  strictPaths: string[];
  warningRatioThreshold: number;
}

export interface FlightPolicyUpdate {
  maxSessionDurationMs?: number;
  maxSpendUsd?: number;
  maxActionDurationMs?: number;
  allowedTools?: string[];
  strictPaths?: string[];
  warningRatioThreshold?: number;
}

export interface SessionRecord {
  id: string;
  agentName: string;
  intent: string;
  ownerEmail: string | null;
  status: SessionStatus;
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
  policy: SessionPolicy;
  cumulativeSpendUsd: number;
  cumulativeDurationMs: number;
  totalEvents: number;
  warningCount: number;
  killReason: string | null;
  labels: string[];
}

export interface EventFrame {
  id: string;
  sessionId: string;
  agentName: string;
  category: EventCategory;
  severity: EventSeverity;
  createdAt: string;
  sequence: number;
  detail: Record<string, unknown>;
  action?: string;
  tool?: string;
  durationMs?: number;
  spendUsd?: number;
  durationMsDelta?: number;
  spendUsdDelta?: number;
  prevHash: string;
  hash: string;
}

export interface EventRequest {
  sessionId?: string;
  agentName: string;
  intent: string;
  category: EventCategory;
  action: string;
  tool?: string;
  durationMs?: number;
  spendUsd?: number;
  detail?: Record<string, unknown>;
  ownerEmail?: string;
}

export interface Evaluation {
  severity: EventSeverity;
  reasons: string[];
  warningScore: number;
}

export interface EventEnvelope {
  event: EventFrame;
  decision: Evaluation;
  session: SessionRecord;
}

export interface SessionSummary {
  session: SessionRecord;
  events: EventFrame[];
  auditDigest: string;
  riskScore: number;
}

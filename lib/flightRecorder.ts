import {
  EventCategory,
  EventEnvelope,
  EventRequest,
} from './types';

interface FlightRecorderConfig {
  endpoint: string;
  agentName: string;
  intent: string;
  sessionId?: string;
  ownerEmail?: string;
  /** Sent as `x-api-key` on every request. Required if the deployment sets
   *  FLIGHT_RECORDER_API_KEY; omit for the default open demo setup. */
  apiKey?: string;
}

interface FrameInput {
  category: EventCategory;
  action: string;
  tool?: string;
  durationMs?: number;
  spendUsd?: number;
  detail?: Record<string, unknown>;
}

interface PolicyPreview {
  severity: 'ok' | 'warning' | 'blocked';
  reasons: string[];
  maxActionDurationMs?: number;
}

function withTimeout<T>(promise: Promise<T>, ms: number | undefined, label: string): Promise<T> {
  if (!ms || ms <= 0) return promise;
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Action "${label}" exceeded max action duration of ${ms}ms`)),
      ms,
    );
  });
  // NOTE: this only stops *waiting* on the original promise -- it can't
  // forcibly cancel arbitrary in-flight work (JS has no generic abort for
  // that). Combined with the pre-flight precheck below, it still gives a
  // hard, predictable failure point instead of silently letting an
  // over-budget action run to completion unflagged.
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer)) as Promise<T>;
}

export class AgentFlightRecorder {
  private config: FlightRecorderConfig;

  constructor(config: FlightRecorderConfig) {
    this.config = config;
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.config.apiKey ? { 'x-api-key': this.config.apiKey } : {}),
    };
  }

  async init(): Promise<string> {
    if (this.config.sessionId) {
      return this.config.sessionId;
    }

    const response = await fetch(`${this.config.endpoint}/api/sessions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        agentName: this.config.agentName,
        intent: this.config.intent,
        ownerEmail: this.config.ownerEmail,
      }),
    });

    if (!response.ok) {
      throw new Error(`Could not initialize session: HTTP ${response.status}`);
    }

    const payload = await response.json();
    if (!payload?.session?.id) {
      throw new Error('Could not initialize session: malformed response');
    }

    const { id } = payload.session;
    this.config.sessionId = id;
    return id;
  }

  async emit(frame: FrameInput): Promise<{ envelope: EventEnvelope }> {
    const sessionId = await this.init();
    const request: Omit<EventRequest, 'category'> & { category: EventCategory } = {
      sessionId,
      agentName: this.config.agentName,
      intent: this.config.intent,
      category: frame.category,
      action: frame.action,
      tool: frame.tool,
      durationMs: frame.durationMs,
      spendUsd: frame.spendUsd,
      detail: frame.detail,
      ownerEmail: this.config.ownerEmail,
    };

    const response = await fetch(`${this.config.endpoint}/api/events`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(request),
    });

    const payload = await response.json();
    if (!payload?.envelope) {
      throw new Error(`Flight recorder: unexpected response recording "${frame.action}" (HTTP ${response.status})`);
    }

    return payload as { envelope: EventEnvelope };
  }

  /**
   * Asks the recorder whether an action would be blocked, WITHOUT recording
   * anything or spending any of the session's duration/spend budget. This is
   * what lets runAction() refuse to start a disallowed or already-over-budget
   * action instead of only noticing after the fact.
   */
  async checkPolicy(frame: { action: string; tool?: string; spendUsd?: number; durationMs?: number }): Promise<PolicyPreview> {
    const sessionId = await this.init();
    const response = await fetch(`${this.config.endpoint}/api/precheck`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        sessionId,
        category: 'action',
        action: frame.action,
        tool: frame.tool,
        spendUsd: frame.spendUsd,
        durationMs: frame.durationMs,
      }),
    });

    const payload = await response.json();
    return {
      severity: payload?.decision?.severity ?? 'ok',
      reasons: payload?.decision?.reasons ?? [],
      maxActionDurationMs: payload?.policy?.maxActionDurationMs,
    };
  }

  async runAction<T>(action: string, fn: () => Promise<T>, options?: { tool?: string; spendUsd?: number }): Promise<T> {
    // Pre-flight: catches everything knowable in advance (disallowed tool,
    // kill switch engaged, budget already exhausted, intent off declared
    // path) BEFORE fn() runs, so a blocked action never executes its real
    // side effects. Previously fn() always ran first and blocking only threw
    // after the fact -- too late for anything irreversible.
    const precheck = await this.checkPolicy({ action, tool: options?.tool, spendUsd: options?.spendUsd });
    if (precheck.severity === 'blocked') {
      await this.emit({
        category: 'alert',
        action: `Blocked before execution: ${action}`,
        tool: options?.tool,
        detail: { reasons: precheck.reasons, phase: 'pre-flight' },
      });
      throw new Error(`Flight recorder blocked "${action}" before execution: ${precheck.reasons.join('; ')}`);
    }

    const start = performance.now();
    try {
      const result = await withTimeout(fn(), precheck.maxActionDurationMs, action);
      const durationMs = Math.round(performance.now() - start);
      const { envelope } = await this.emit({
        category: 'action',
        action,
        tool: options?.tool,
        durationMs,
        spendUsd: options?.spendUsd,
        detail: { resultType: typeof result },
      });

      // Duration-driven blocks can only be known once the action has
      // actually finished (or timed out above), so this remains a
      // safety-net check after the fact for anything the precheck couldn't
      // have predicted.
      if (envelope.decision.severity === 'blocked') {
        throw new Error(`Flight recorder blocked action after execution: ${envelope.event.action} — ${envelope.decision.reasons.join('; ')}`);
      }

      return result;
    } catch (error) {
      await this.emit({
        category: 'alert',
        action: `Error in action ${action}`,
        tool: options?.tool,
        detail: { error: String(error) },
      });
      throw error;
    }
  }

  async plan(summary: string) {
    return this.emit({
      category: 'plan',
      action: 'plan checkpoint',
      detail: { summary },
    });
  }
}

export async function replayFrames(endpoint: string, sessionId: string): Promise<string[]> {
  const response = await fetch(`${endpoint}/api/events?sessionId=${encodeURIComponent(sessionId)}&limit=200`);
  const payload = await response.json();
  return (payload.events || []).map((event: any) => JSON.stringify(event, null, 2));
}

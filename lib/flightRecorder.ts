import {
  EventCategory,
  EventEnvelope,
  EventRequest,
  Evaluation,
} from './types';

interface FlightRecorderConfig {
  endpoint: string;
  agentName: string;
  intent: string;
  sessionId?: string;
  ownerEmail?: string;
}

interface FrameInput {
  category: EventCategory;
  action: string;
  tool?: string;
  durationMs?: number;
  spendUsd?: number;
  detail?: Record<string, unknown>;
}

export class AgentFlightRecorder {
  private config: FlightRecorderConfig;

  constructor(config: FlightRecorderConfig) {
    this.config = config;
  }

  async init(): Promise<string> {
    if (this.config.sessionId) {
      return this.config.sessionId;
    }

    const response = await fetch(`${this.config.endpoint}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agentName: this.config.agentName,
        intent: this.config.intent,
        ownerEmail: this.config.ownerEmail,
      }),
    });

    const payload = await response.json();
    if (!payload?.session?.id) {
      throw new Error('Could not initialize session');
    }

    const { id } = payload.session;
    this.config.sessionId = id;
    return id;
  }

  async emit(frame: FrameInput): Promise<{ envelope: EventEnvelope; decision: Evaluation }>{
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });

    const payload = await response.json();
    return payload as { envelope: EventEnvelope; decision: Evaluation };
  }

  async runAction<T>(action: string, fn: () => Promise<T>, options?: { tool?: string; spendUsd?: number }) {
    const start = performance.now();
    try {
      const result = await fn();
      const durationMs = Math.round(performance.now() - start);
      const response = await this.emit({
        category: 'action',
        action,
        tool: options?.tool,
        durationMs,
        spendUsd: options?.spendUsd,
        detail: { resultType: typeof result },
      });

      if (response.decision.severity === 'blocked') {
        throw new Error(`Flight recorder blocked action: ${response.envelope.event.action}`);
      }

      return result;
    } catch (error) {
      await this.emit({
        category: 'alert',
        action: `Error in action ${action}`,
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

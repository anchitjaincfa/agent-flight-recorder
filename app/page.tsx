'use client';

import { useEffect, useMemo, useState } from 'react';

type Role = 'engineer' | 'cfo';

type SessionStatus = 'running' | 'blocked' | 'killed' | 'completed';

type Session = {
  id: string;
  agentName: string;
  intent: string;
  ownerEmail: string | null;
  status: SessionStatus;
  startedAt: string;
  updatedAt: string;
  cumulativeSpendUsd: number;
  cumulativeDurationMs: number;
  totalEvents: number;
  warningCount: number;
  killReason: string | null;
  labels: string[];
  policy: {
    maxSessionDurationMs: number;
    maxSpendUsd: number;
    maxActionDurationMs: number;
    allowedTools: string[];
    strictPaths: string[];
    warningRatioThreshold: number;
  };
};

type EventFrame = {
  id: string;
  sessionId: string;
  agentName: string;
  category: string;
  severity: 'ok' | 'warning' | 'blocked';
  createdAt: string;
  sequence: number;
  action?: string;
  tool?: string;
  durationMs?: number;
  spendUsd?: number;
  detail: Record<string, unknown>;
  hash: string;
  prevHash: string;
};

type SessionSummary = {
  session: Session;
  events: EventFrame[];
  auditDigest: string;
  riskScore: number;
};

const money = (value: number) => `$${value.toFixed(2)}`;
const formatMs = (value: number) => `${(value / 1000).toFixed(1)}s`;

// Only sent if the deployment sets NEXT_PUBLIC_FLIGHT_RECORDER_API_KEY to
// match its server-side FLIGHT_RECORDER_API_KEY; harmless no-op otherwise.
const jsonHeaders = (): Record<string, string> => {
  const apiKey = process.env.NEXT_PUBLIC_FLIGHT_RECORDER_API_KEY;
  return {
    'Content-Type': 'application/json',
    ...(apiKey ? { 'x-api-key': apiKey } : {}),
  };
};

function statusClass(status: SessionStatus) {
  if (status === 'running') return 'ok';
  if (status === 'blocked') return 'warn';
  return 'bad';
}

function statusLabel(status: SessionStatus) {
  if (status === 'running') return 'Running';
  if (status === 'blocked') return 'Blocked';
  if (status === 'killed') return 'Killed';
  return 'Completed';
}

export default function Home() {
  const [role, setRole] = useState<Role>('engineer');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [frames, setFrames] = useState<EventFrame[]>([]);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [selectedFrameIndex, setSelectedFrameIndex] = useState<number>(-1);
  const [policyForm, setPolicyForm] = useState({
    maxSpendUsd: 20,
    maxSessionDurationMs: 300000,
    maxActionDurationMs: 5000,
    warningRatioThreshold: 0.35,
    allowedTools: 'web.fetch, db.query, mail.send, file.read, memory.write',
    strictPaths: 'agent, workflow, support',
  });
  const [isLoading, setIsLoading] = useState(true);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.id === selectedId) ?? null,
    [sessions, selectedId],
  );

  const selectedFrame = useMemo(() => {
    if (!frames.length) return null;
    if (selectedFrameIndex < 0) return frames[frames.length - 1];
    return frames[Math.min(selectedFrameIndex, frames.length - 1)] ?? null;
  }, [frames, selectedFrameIndex]);

  const loadSessions = async () => {
    const response = await fetch('/api/sessions');
    const payload = await response.json();
    const newSessions = payload.sessions || [];
    setSessions(newSessions);

    if (!selectedId && newSessions.length > 0) {
      setSelectedId(newSessions[0].id);
    }
    if (!newSessions.length) {
      setSelectedId('');
      setFrames([]);
      setSummary(null);
    }
  };

  const loadEvents = async (sessionId: string) => {
    const response = await fetch(`/api/events?sessionId=${encodeURIComponent(sessionId)}&limit=400`);
    const payload = await response.json();
    const items: EventFrame[] = payload.events || [];
    setFrames(items);
    setSelectedFrameIndex(items.length ? items.length - 1 : -1);
  };

  const loadSummary = async (sessionId: string) => {
    const response = await fetch(`/api/sessions/${sessionId}`);
    if (!response.ok) {
      setSummary(null);
      return;
    }
    const payload = await response.json();
    setSummary(payload as SessionSummary);
  };

  const refresh = async () => {
    await loadSessions();
    if (selectedId) {
      await Promise.all([loadEvents(selectedId), loadSummary(selectedId)]);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    void refresh();
    const interval = setInterval(() => {
      void refresh();
    }, 3000);
    return () => clearInterval(interval);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedSession) {
      setPolicyForm({
        maxSpendUsd: 20,
        maxSessionDurationMs: 300000,
        maxActionDurationMs: 5000,
        warningRatioThreshold: 0.35,
        allowedTools: 'web.fetch, db.query, mail.send, file.read, memory.write',
        strictPaths: 'agent, workflow, support',
      });
      return;
    }

    setPolicyForm({
      maxSpendUsd: selectedSession.policy.maxSpendUsd,
      maxSessionDurationMs: selectedSession.policy.maxSessionDurationMs,
      maxActionDurationMs: selectedSession.policy.maxActionDurationMs,
      warningRatioThreshold: selectedSession.policy.warningRatioThreshold,
      allowedTools: selectedSession.policy.allowedTools.join(', '),
      strictPaths: selectedSession.policy.strictPaths.join(', '),
    });
  }, [selectedSession]);

  useEffect(() => {
    if (selectedId) {
      void loadEvents(selectedId);
      void loadSummary(selectedId);
    }
  }, [selectedId]);

  const createSession = async () => {
    const response = await fetch('/api/sessions', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({
        agentName: 'quickstart-agent',
        intent: 'agent workflow for support ops',
        ownerEmail: 'founder@local.dev',
      }),
    });
    const payload = await response.json();
    await loadSessions();
    setSelectedId(payload.session.id);
  };

  const runDemo = async () => {
    const response = await fetch('/api/demo', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ sessionId: selectedId || undefined, includeViolation: true }),
    });
    const payload = await response.json();
    await loadSessions();
    setSelectedId(payload.session.id);
  };

  const applyPolicy = async () => {
    if (!selectedId) return;
    await fetch(`/api/sessions`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({
        sessionId: selectedId,
        policy: {
          maxSpendUsd: Number(policyForm.maxSpendUsd),
          maxSessionDurationMs: Number(policyForm.maxSessionDurationMs),
          maxActionDurationMs: Number(policyForm.maxActionDurationMs),
          warningRatioThreshold: Number(policyForm.warningRatioThreshold),
          allowedTools: policyForm.allowedTools.split(',').map((entry) => entry.trim()).filter(Boolean),
          strictPaths: policyForm.strictPaths.split(',').map((entry) => entry.trim()).filter(Boolean),
        },
      }),
    });
    await refresh();
  };

  const toggleKill = async () => {
    if (!selectedId || !selectedSession) return;
    if (selectedSession.status === 'killed') {
      await fetch('/api/kill', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ scope: 'session', sessionId: selectedId, active: false }),
      });
      return;
    }

    await fetch('/api/kill', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ scope: 'session', sessionId: selectedId, active: true, reason: 'manual stop' }),
    });
  };

  const complete = async () => {
    if (!selectedId) return;
    await fetch(`/api/sessions/${selectedId}`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ action: 'complete' }),
    });
    await refresh();
  };

  const exportReport = () => {
    if (!selectedId) return;
    window.open(`/api/report/${selectedId}`, '_blank', 'noopener');
  };

  return (
    <main className="page">
      <div className="header">
        <div>
          <h1>AI Agent Flight Recorder</h1>
          <div className="tag">Observability + policy controls for autonomous agents</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className={`tag ${role === 'engineer' ? 'ok' : ''}`}>Mode</span>
          <button className={`btn ${role === 'engineer' ? 'primary' : ''}`} type="button" onClick={() => setRole('engineer')}>
            Engineer
          </button>
          <button className={`btn ${role === 'cfo' ? 'primary' : ''}`} type="button" onClick={() => setRole('cfo')}>
            CFO
          </button>
          <button className="btn primary" type="button" onClick={runDemo}>
            Run demo
          </button>
        </div>
      </div>

      {isLoading && <p>Loading sessions...</p>}

      <div className="grid">
        <section className="card sessions">
          <div className="row">
            <h2>Sessions</h2>
            <button className="btn primary" type="button" onClick={createSession}>
              + New session
            </button>
          </div>
          {sessions.length === 0 ? (
            <p style={{ color: 'var(--text-dim)' }}>No sessions yet. Create one to begin.</p>
          ) : (
            sessions.map((session) => (
              <button
                key={session.id}
                className={`session-item ${session.id === selectedId ? 'active' : ''}`}
                type="button"
                onClick={() => setSelectedId(session.id)}
              >
                <div className="row">
                  <strong>{session.agentName}</strong>
                  <span className={`tag ${statusClass(session.status)}`}>{statusLabel(session.status)}</span>
                </div>
                <p style={{ marginTop: 6, marginBottom: 6, color: 'var(--text-dim)' }}>{session.intent}</p>
                <div className="pills">
                  <span className="tag">{money(session.cumulativeSpendUsd)} spent</span>
                  <span className="tag">{formatMs(session.cumulativeDurationMs)}</span>
                  <span className="tag">{session.totalEvents} events</span>
                </div>
              </button>
            ))
          )}
        </section>

        <section className="card">
          {!selectedSession ? (
            <p style={{ color: 'var(--text-dim)' }}>Select a session or create a new one.</p>
          ) : (
            <div className="stack">
              <div className="row">
                <h2>{selectedSession.agentName}</h2>
                <span className={`tag ${statusClass(selectedSession.status)}`}>{statusLabel(selectedSession.status)}</span>
              </div>
              <p style={{ marginTop: 0, color: 'var(--text-dim)' }}>{selectedSession.intent}</p>

              <div className="row" style={{ justifyContent: 'flex-start', gap: 14 }}>
                <button className="btn" type="button" onClick={toggleKill}>
                  {selectedSession.status === 'killed' ? 'Release kill switch' : 'Kill session'}
                </button>
                <button className="btn primary" type="button" onClick={complete} disabled={selectedSession.status === 'completed'}>
                  Mark complete
                </button>
                <button className="btn" type="button" onClick={exportReport}>
                  Download audit
                </button>
              </div>

              <div className="row" style={{ flexWrap: 'wrap' }}>
                <div className="card" style={{ flex: 1, minWidth: 180 }}>
                  <h3>Health</h3>
                  <p className="log-meta">Kill reason: {selectedSession.killReason ?? '—'}</p>
                  <p className="log-meta">Warnings: {selectedSession.warningCount}</p>
                  <p className="log-meta">Last updated: {new Date(selectedSession.updatedAt).toLocaleTimeString()}</p>
                </div>
                <div className="card" style={{ flex: 1, minWidth: 180 }}>
                  <h3>Audit</h3>
                  <p className="log-meta">Risk score: {summary?.riskScore?.toFixed?.(0) ?? '0'}</p>
                  <p className="log-meta">Events: {selectedSession.totalEvents}</p>
                  <p className="log-meta">Digest: <code>{summary?.auditDigest?.slice(0, 24) ?? 'n/a'}</code></p>
                </div>
                <div className="card" style={{ flex: 1, minWidth: 180 }}>
                  <h3>Spend/Duration</h3>
                  <p className="log-meta">Spend budget: {money(selectedSession.cumulativeSpendUsd)} / {money(selectedSession.policy.maxSpendUsd)}</p>
                  <p className="log-meta">Duration: {formatMs(selectedSession.cumulativeDurationMs)} / {formatMs(selectedSession.policy.maxSessionDurationMs)}</p>
                </div>
              </div>

              {role === 'engineer' && (
                <div className="card">
                  <h3>Policy controls</h3>
                  <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 12 }}>
                    <label>
                      Max spend
                      <input
                        className="input"
                        type="number"
                        min={1}
                        step={0.5}
                        value={policyForm.maxSpendUsd}
                        onChange={(event) => setPolicyForm((prev) => ({ ...prev, maxSpendUsd: Number(event.target.value) }))}
                      />
                    </label>
                    <label>
                      Max session duration (ms)
                      <input
                        className="input"
                        type="number"
                        min={1000}
                        value={policyForm.maxSessionDurationMs}
                        onChange={(event) => setPolicyForm((prev) => ({ ...prev, maxSessionDurationMs: Number(event.target.value) }))}
                      />
                    </label>
                    <label>
                      Max action duration (ms)
                      <input
                        className="input"
                        type="number"
                        min={100}
                        value={policyForm.maxActionDurationMs}
                        onChange={(event) => setPolicyForm((prev) => ({ ...prev, maxActionDurationMs: Number(event.target.value) }))}
                      />
                    </label>
                    <label>
                      Warning threshold
                      <input
                        className="input"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={policyForm.warningRatioThreshold}
                        onChange={(event) => setPolicyForm((prev) => ({ ...prev, warningRatioThreshold: Number(event.target.value) }))}
                      />
                    </label>
                    <label>
                      Allowed tools (comma-separated)
                      <input
                        className="input"
                        type="text"
                        value={policyForm.allowedTools}
                        onChange={(event) => setPolicyForm((prev) => ({ ...prev, allowedTools: event.target.value }))}
                      />
                    </label>
                    <label>
                      Intent paths (comma-separated)
                      <input
                        className="input"
                        type="text"
                        value={policyForm.strictPaths}
                        onChange={(event) => setPolicyForm((prev) => ({ ...prev, strictPaths: event.target.value }))}
                      />
                    </label>
                  </div>
                  <button className="btn primary" type="button" onClick={applyPolicy}>Save policy</button>
                </div>
              )}

              <div className="card">
                <div className="row" style={{ gap: 16, alignItems: 'stretch' }}>
                  <h3 style={{ margin: 0 }}>Session timeline</h3>
                  <span className="tag">Frames: {frames.length}</span>
                </div>

                <input
                  className="input"
                  type="range"
                  min={0}
                  max={Math.max(0, frames.length - 1)}
                  value={selectedFrameIndex < 0 ? 0 : selectedFrameIndex}
                  onChange={(event) => setSelectedFrameIndex(Number(event.target.value))}
                />

                {selectedFrame ? (
                  <div className="card" style={{ background: '#0b1224' }}>
                    <p><strong>Frame {selectedFrame.sequence}</strong> · {selectedFrame.action}</p>
                    <p className="log-meta">{new Date(selectedFrame.createdAt).toLocaleString()}</p>
                    <p className="log-meta">Tool: {selectedFrame.tool ?? 'n/a'} | Severity: {selectedFrame.severity} | Spend: {money(selectedFrame.spendUsd ?? 0)} | Time: {formatMs(selectedFrame.durationMs ?? 0)}</p>
                    <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: '#cbd5e1', margin: '10px 0 0' }}>{JSON.stringify(selectedFrame.detail, null, 2)}</pre>
                  </div>
                ) : (
                  <p style={{ color: 'var(--text-dim)' }}>No frames yet.</p>
                )}

                <div className="timeline">
                  {frames.map((frame) => (
                    <div className="log-row" key={frame.id}>
                      <div className="row">
                        <strong>
                          {frame.sequence}. {frame.action}
                        </strong>
                        <span className={`tag ${frame.severity === 'ok' ? 'ok' : frame.severity === 'warning' ? 'warn' : 'bad'}`}>
                          {frame.severity}
                        </span>
                      </div>
                      <p className="log-meta">
                        {frame.tool ?? 'system'} • {formatMs(frame.durationMs ?? 0)} • {money(frame.spendUsd ?? 0)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {role === 'cfo' && summary && (
                <div className="card">
                  <h3>CFO reporting view</h3>
                  <p className="log-meta">Audit digest: <code>{summary.auditDigest}</code></p>
                  <p className="log-meta">Policy hits: {summary.events.filter((event) => event.severity === 'blocked').length} blocked, {summary.events.filter((event) => event.severity === 'warning').length} warned</p>
                  <p className="log-meta">Owner: {summary.session.ownerEmail ?? 'not tagged'}</p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <p className="footer">
        Built from Ideabrowser brief dated 2026-08-04 · free developer monitoring, premium audit-grade reporting.
      </p>
    </main>
  );
}

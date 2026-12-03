/**
 * Multi-channel state store unifying Open Webhook updates, AI Hook rollups,
 * Local JSON feeds, and built-in Pomodoro snapshots.
 */

const VALID_STATES = new Set(['idle', 'running', 'alert', 'done', 'error']);
const STALE_AI_MS = 10 * 60 * 1000;
const DEFAULT_ESCALATE_MS = 1500;
const APPROVAL_GATED_TOOLS = new Set([
  'run_command',
  'write_file',
  'edit_file',
  'Bash',
  'Write',
  'Edit',
  'NotebookEdit',
  'MultiEdit',
]);

export function normalizeState(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'decision' || s === 'warning' || s === 'attn' || s === 'waiting') return 'alert';
  if (s === 'active' || s === 'busy') return 'running';
  if (s === 'ok' || s === 'success' || s === 'complete') return 'done';
  if (s === 'fail' || s === 'failed') return 'error';
  return VALID_STATES.has(s) ? s : 'idle';
}

function defaultChannelRecord() {
  return {
    status: {
      state: 'idle',
      title: 'READY',
      subtitle: '',
      reason: '',
      updatedAt: 0,
      expiresAt: null,
      source: 'webhook',
    },
    metric: null,
    strip: null,
    conversations: {},
  };
}

export class StateStore {
  constructor(opts = {}) {
    this.channels = new Map();
    this.escalateMs = Number.isFinite(Number(opts.escalateMs))
      ? Number(opts.escalateMs)
      : DEFAULT_ESCALATE_MS;
  }

  _ensure(channel = 'default') {
    const key = String(channel || 'default').trim() || 'default';
    if (!this.channels.has(key)) {
      this.channels.set(key, defaultChannelRecord());
    }
    return this.channels.get(key);
  }

  setStatus(channel, payload = {}, nowMs = Date.now()) {
    const rec = this._ensure(channel);
    const state = normalizeState(payload.state);
    const ttlMs = Number(payload.ttlMs);
    rec.status = {
      state,
      title: String(payload.title ?? rec.status.title ?? 'STATUS'),
      subtitle: String(payload.subtitle ?? ''),
      reason: String(payload.reason ?? ''),
      updatedAt: nowMs,
      expiresAt: Number.isFinite(ttlMs) && ttlMs > 0 ? nowMs + ttlMs : null,
      source: String(payload.source || 'webhook'),
    };
    return rec.status;
  }

  setMetric(channel, payload = {}, nowMs = Date.now()) {
    const rec = this._ensure(channel);
    const pct = payload.percent === null || payload.percent === undefined
      ? null
      : Math.max(0, Math.min(100, Math.round(Number(payload.percent) || 0)));
    rec.metric = {
      title: String(payload.title || 'METRIC'),
      value: String(payload.value ?? (pct !== null ? `${pct}%` : '--')),
      percent: pct,
      subLeft: String(payload.subLeft ?? ''),
      subRight: String(payload.subRight ?? ''),
      color: payload.color ? String(payload.color) : null,
      status: payload.status ? normalizeState(payload.status) : rec.status.state,
      updatedAt: nowMs,
    };
    return rec.metric;
  }

  setStrip(channel, payload = {}, nowMs = Date.now()) {
    const rec = this._ensure(channel);
    const rawProg = Number(payload.progress);
    const progress = Number.isFinite(rawProg) ? Math.max(0, Math.min(1, rawProg)) : null;
    rec.strip = {
      title: String(payload.title || 'LIVE STRIP'),
      hero: String(payload.hero ?? '--'),
      subText: String(payload.subText ?? ''),
      rightLabel: String(payload.rightLabel ?? ''),
      rightValue: String(payload.rightValue ?? ''),
      rightSub: String(payload.rightSub ?? ''),
      progress,
      accent: payload.accent ? String(payload.accent) : '#38BDF8',
      updatedAt: nowMs,
    };
    return rec.strip;
  }

  ingestAiHookEvent(payload = {}, nowMs = Date.now()) {
    const rec = this._ensure('ai');
    const convs = rec.conversations;

    // Prune stale running/alert conversations
    for (const [id, c] of Object.entries(convs)) {
      const ts = Number(c?.updatedAt || 0);
      if ((c?.status === 'running' || c?.status === 'alert') && (!ts || nowMs - ts > STALE_AI_MS)) {
        delete convs[id];
      }
    }

    const convId = String(payload.conversationId || 'default');
    const kind = String(payload.kind || 'status');
    const toolName = String(payload.toolName || '');
    const source = String(payload.source || 'ai');

    let next = { ...(convs[convId] || {}), source, updatedAt: nowMs };

    if (kind === 'running') {
      next = { status: 'running', reason: '', source, pendingTool: null, updatedAt: nowMs };
    } else if (kind === 'pre_tool') {
      if (payload.requiresAttention || toolName === 'ask_question' || toolName === 'AskUserQuestion') {
        next = {
          status: 'alert',
          reason: toolName || 'input',
          source,
          pendingTool: { name: toolName, since: nowMs },
          updatedAt: nowMs,
        };
      } else if (APPROVAL_GATED_TOOLS.has(toolName)) {
        next = {
          status: 'running',
          reason: toolName,
          source,
          pendingTool: { name: toolName, since: nowMs },
          updatedAt: nowMs,
        };
      } else {
        next = { status: 'running', reason: toolName, source, pendingTool: null, updatedAt: nowMs };
      }
    } else if (kind === 'post_tool') {
      next = { status: 'running', reason: '', source, pendingTool: null, updatedAt: nowMs };
    } else if (kind === 'alert') {
      next = {
        status: 'alert',
        reason: String(payload.reason || toolName || 'attention'),
        source,
        pendingTool: next.pendingTool || null,
        updatedAt: nowMs,
      };
    } else if (kind === 'done') {
      next = { status: 'done', reason: 'done', source, pendingTool: null, updatedAt: nowMs };
    } else if (kind === 'error') {
      next = { status: 'error', reason: String(payload.reason || 'error'), source, pendingTool: null, updatedAt: nowMs };
    } else if (kind === 'idle') {
      next = { status: 'idle', reason: String(payload.reason || ''), source, pendingTool: null, updatedAt: nowMs };
    }

    convs[convId] = next;
    const effective = this.getChannelState('ai', nowMs);
    this._syncAiVisualSummaries(rec, effective, nowMs);
    return effective;
  }

  replaceAiSnapshot(snapshotObj, nowMs = Date.now()) {
    if (!snapshotObj || typeof snapshotObj !== 'object') return this.getChannelState('ai', nowMs);
    const rec = this._ensure('ai');
    if (snapshotObj.conversations && typeof snapshotObj.conversations === 'object') {
      rec.conversations = snapshotObj.conversations;
    } else if (snapshotObj.state) {
      this.setStatus('ai', snapshotObj, nowMs);
    }
    const effective = this.getChannelState('ai', nowMs);
    this._syncAiVisualSummaries(rec, effective, nowMs);
    return effective;
  }

  _syncAiVisualSummaries(rec, effective, nowMs) {
    const convList = Object.values(rec.conversations || {});
    const activeCount = convList.filter((c) => c?.status === 'running' || c?.status === 'alert').length;
    const doneCount = convList.filter((c) => c?.status === 'done').length;

    const labels = {
      idle: { val: 'READY', col: '#64748B', sub: 'No active runs' },
      running: { val: 'ACTIVE', col: '#38BDF8', sub: `${activeCount || 1} running` },
      alert: { val: 'ATTN', col: '#F59E0B', sub: 'Needs approval' },
      done: { val: 'DONE', col: '#3ECF6B', sub: `${doneCount || 1} finished` },
      error: { val: 'ERROR', col: '#EF4444', sub: 'Check output' },
    };
    const info = labels[effective] || labels.idle;

    rec.metric = {
      title: 'AI AGENT',
      value: info.val,
      percent: effective === 'done' ? 100 : effective === 'running' ? 65 : effective === 'alert' ? 90 : null,
      subLeft: info.sub,
      subRight: `${convList.length} sess`,
      color: info.col,
      status: effective,
      updatedAt: nowMs,
    };

    rec.strip = {
      title: 'AI AGENT STATUS',
      hero: info.val,
      subText: info.sub,
      rightLabel: 'SESSIONS',
      rightValue: String(activeCount),
      rightSub: `${convList.length} tracked`,
      progress: effective === 'done' ? 1 : effective === 'running' ? 0.65 : effective === 'alert' ? 0.85 : 0,
      accent: info.col,
      updatedAt: nowMs,
    };
  }

  clearChannelAlerts(channel = 'default', mode = 'done_or_error', nowMs = Date.now()) {
    const rec = this._ensure(channel);
    if (channel === 'ai') {
      const convs = rec.conversations || {};
      if (mode === 'all') {
        rec.conversations = {};
      } else if (mode === 'alert') {
        for (const c of Object.values(convs)) {
          if (c?.status === 'alert' || c?.pendingTool) {
            c.status = 'running';
            c.reason = '';
            c.pendingTool = null;
            c.updatedAt = nowMs;
          }
        }
      } else {
        for (const [id, c] of Object.entries(convs)) {
          if (c?.status === 'done' || c?.status === 'error') {
            delete convs[id];
          }
        }
      }
      const eff = this.getChannelState('ai', nowMs);
      this._syncAiVisualSummaries(rec, eff, nowMs);
      return eff;
    }

    if (mode === 'all' || rec.status.state === 'done' || rec.status.state === 'error' || (mode === 'alert' && rec.status.state === 'alert')) {
      rec.status.state = 'idle';
      rec.status.subtitle = '';
      rec.status.expiresAt = null;
      rec.status.updatedAt = nowMs;
    }
    return rec.status.state;
  }

  getChannelState(channel = 'default', nowMs = Date.now()) {
    const rec = this._ensure(channel);
    if (channel === 'ai' && Object.keys(rec.conversations || {}).length > 0) {
      let hasAlert = false;
      let hasError = false;
      let hasRunning = false;
      let hasDone = false;

      for (const c of Object.values(rec.conversations)) {
        if (!c || typeof c !== 'object') continue;
        const ts = Number(c.updatedAt || 0);
        if ((c.status === 'running' || c.status === 'alert') && (!ts || nowMs - ts > STALE_AI_MS)) {
          continue;
        }
        if (c.status === 'alert') {
          hasAlert = true;
        } else if (c.status === 'running' && c.pendingTool?.since) {
          if (nowMs - Number(c.pendingTool.since) >= this.escalateMs) {
            hasAlert = true;
          } else {
            hasRunning = true;
          }
        } else if (c.status === 'running') {
          hasRunning = true;
        } else if (c.status === 'error') {
          hasError = true;
        } else if (c.status === 'done') {
          hasDone = true;
        }
      }

      if (hasAlert) return 'alert';
      if (hasError) return 'error';
      if (hasRunning) return 'running';
      if (hasDone) return 'done';
      return 'idle';
    }

    if (rec.status.expiresAt && nowMs >= rec.status.expiresAt) {
      rec.status.state = 'idle';
      rec.status.expiresAt = null;
    }
    return rec.status.state || 'idle';
  }

  getChannelRecord(channel = 'default', nowMs = Date.now()) {
    const rec = this._ensure(channel);
    const state = this.getChannelState(channel, nowMs);
    return {
      state,
      status: rec.status,
      metric: rec.metric,
      strip: rec.strip,
    };
  }

  triggerTest(channel = 'default', durationMs = 5000, nowMs = Date.now()) {
    const ms = Math.max(1000, Math.min(30_000, Number(durationMs) || 5000));
    this.setStatus(channel, {
      state: 'alert',
      title: 'TEST SIGNAL',
      subtitle: 'Live Deck Connected',
      ttlMs: ms,
      source: 'test',
    }, nowMs);
    this.setMetric(channel, {
      title: 'TEST METRIC',
      value: '99%',
      percent: 99,
      subLeft: 'Live Deck OK',
      subRight: `${Math.round(ms / 1000)}s test`,
      color: '#3ECF6B',
      status: 'alert',
    }, nowMs);
    this.setStrip(channel, {
      title: 'LIVE DECK CONNECTED',
      hero: 'READY',
      subText: 'signal test active',
      rightLabel: 'CHANNEL',
      rightValue: String(channel).toUpperCase().slice(0, 8),
      rightSub: `${Math.round(ms / 1000)}s test`,
      progress: 0.78,
      accent: '#3ECF6B',
    }, nowMs);
    return this.getChannelRecord(channel, nowMs);
  }

  dumpAll(nowMs = Date.now()) {
    const out = {};
    for (const key of this.channels.keys()) {
      out[key] = this.getChannelRecord(key, nowMs);
    }
    return out;
  }
}

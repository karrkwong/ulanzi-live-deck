import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import UlanziApi from './plugin-common-node/index.js';
import { PomodoroEngine } from './pomodoro.js';
import { StateStore } from './store.js';
import { FileFeedWatcher, normalizeCustomFilePayload } from './file_watcher.js';
import { IntegrationManager } from './integrations.js';
import { renderMetricCard, renderWideStrip } from './renderer.js';
import { createLiveDeckServer } from './http_server.js';

const PLUGIN_UUID = 'io.github.karrkwong.livedeck';
const ACTION_LAMP = 'io.github.karrkwong.livedeck.lamp';
const ACTION_METRIC = 'io.github.karrkwong.livedeck.metric';
const ACTION_STRIP = 'io.github.karrkwong.livedeck.strip';
const ACTION_SMART = 'io.github.karrkwong.livedeck.action';

const HTTP_PORT = Number(process.env.ULANZI_LIVE_DECK_PORT || 48231);
const AI_STATE_FILE = path.join(os.homedir(), '.ulanzi-live-deck', 'state-ai.json');
const ENCODER_KEYS = new Set(['2_3', '3_3', '4_3']);

const LAMP_INDEX = {
  idle: 0,
  running: 1,
  alert: 2,
  done: 3,
  error: 4,
};

const $UD = new UlanziApi();
const INSTANCES = new Map();
const store = new StateStore();
const pomodoro = new PomodoroEngine();
const fileWatcher = new FileFeedWatcher();
const integrations = new IntegrationManager();

let lastAiHttpEventMs = 0;

function log(...args) {
  console.log('[live-deck]', ...args);
}

function decodeCtx(context) {
  try {
    return $UD.decodeContext(context) || {};
  } catch {
    return {};
  }
}

function normalizeSettings(raw = {}) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const source = ['pomodoro', 'ai', 'webhook', 'file'].includes(s.source) ? s.source : 'pomodoro';
  return {
    source,
    channel: String(s.channel || 'default').trim() || 'default',
    theme: String(s.theme || 'midnight'),
    glowPolicy: s.glowPolicy === 'alert_only' ? 'alert_only' : 'smart',
    actionMode: String(s.actionMode || 'pomodoro_toggle'),
    pressBehavior: String(s.pressBehavior || 'auto'),
    layout: String(s.layout || 'auto'),
    filePath: String(s.filePath || ''),
    focusMinutes: s.focusMinutes ? Number(s.focusMinutes) : 25,
    shortBreakMinutes: s.shortBreakMinutes ? Number(s.shortBreakMinutes) : 5,
    appName: String(s.appName || ''),
  };
}

function resolveFileChannelKey(filePath) {
  return `file:${String(filePath || '').trim()}`;
}

function syncCustomFileSources(nowMs = Date.now()) {
  // 1. Sync AI fallback state file if any instance uses 'ai' and file changed more recently than HTTP
  let needsAi = false;
  const customFiles = new Set();
  for (const inst of INSTANCES.values()) {
    if (!inst.active) continue;
    if (inst.settings.source === 'ai') needsAi = true;
    if (inst.settings.source === 'file' && inst.settings.filePath) {
      customFiles.add(inst.settings.filePath);
    }
  }

  if (needsAi) {
    const res = fileWatcher.readJsonCached(AI_STATE_FILE);
    if (res.ok && res.changed && res.mtimeMs >= lastAiHttpEventMs) {
      store.replaceAiSnapshot(res.data, nowMs);
    }
  }

  for (const fp of customFiles) {
    const res = fileWatcher.readJsonCached(fp);
    if (res.ok && res.changed) {
      const ch = resolveFileChannelKey(fp);
      const norm = normalizeCustomFilePayload(res.data, nowMs);
      if (norm?.status) store.setStatus(ch, norm.status, nowMs);
      if (norm?.metric) store.setMetric(ch, norm.metric, nowMs);
      if (norm?.strip) store.setStrip(ch, norm.strip, nowMs);
    }
  }
}

function getDataForInstance(inst, nowMs = Date.now()) {
  const { source, channel, filePath } = inst.settings;

  if (source === 'pomodoro') {
    const p = pomodoro.getSnapshot(nowMs);
    return {
      effectiveState: p.state,
      metric: p.metric,
      strip: p.strip,
    };
  }

  if (source === 'ai') {
    const rec = store.getChannelRecord('ai', nowMs);
    return {
      effectiveState: rec.state,
      metric: rec.metric || {
        title: 'AI AGENT',
        value: 'READY',
        percent: null,
        subLeft: 'Hooks waiting',
        subRight: 'Configure in panel',
        color: '#64748B',
        status: 'idle',
      },
      strip: rec.strip || {
        title: 'AI AGENT STATUS',
        hero: 'READY',
        subText: 'waiting for AI hook event',
        rightLabel: 'SESSIONS',
        rightValue: '0',
        rightSub: 'Open panel to link',
        progress: 0,
        accent: '#38BDF8',
      },
    };
  }

  const targetChannel = source === 'file' ? resolveFileChannelKey(filePath) : channel;
  const rec = store.getChannelRecord(targetChannel, nowMs);
  return {
    effectiveState: rec.state,
    metric: rec.metric || {
      title: source === 'file' ? 'FILE FEED' : targetChannel.toUpperCase(),
      value: rec.status?.title || rec.state.toUpperCase(),
      percent: null,
      subLeft: source === 'file' ? (filePath ? 'Watching JSON' : 'Set file path') : `http://127.0.0.1:${HTTP_PORT}`,
      subRight: rec.state,
      color: '#60A5FA',
      status: rec.state,
    },
    strip: rec.strip || {
      title: source === 'file' ? 'FILE FEED' : `CHANNEL · ${targetChannel.toUpperCase()}`,
      hero: rec.status?.title || rec.state.toUpperCase(),
      subText: rec.status?.subtitle || (source === 'file' ? 'watching local JSON' : 'ready for webhook update'),
      rightLabel: 'STATE',
      rightValue: rec.state.toUpperCase(),
      rightSub: `:${HTTP_PORT}`,
      progress: rec.state === 'done' ? 1 : rec.state === 'running' ? 0.5 : 0,
      accent: '#38BDF8',
    },
  };
}

function renderInstance(inst, force = false, nowMs = Date.now()) {
  if (!inst || !inst.active) return;
  const data = getDataForInstance(inst, nowMs);

  if (inst.actionUuid === ACTION_LAMP) {
    let idx = LAMP_INDEX[data.effectiveState] ?? 0;
    if (inst.settings.glowPolicy === 'alert_only' && idx !== 2 && idx !== 4) {
      idx = 0;
    }
    if (!force && inst.lastStateIdx === idx) return;
    inst.lastStateIdx = idx;
    $UD.setStateIcon(inst.context, idx, '');
    return;
  }

  if (inst.actionUuid === ACTION_SMART) {
    let idx = 0;
    if (data.effectiveState === 'alert' || data.effectiveState === 'error') {
      idx = 2;
    } else if (inst.settings.glowPolicy !== 'alert_only' && data.effectiveState === 'running') {
      idx = 1;
    }
    if (!force && inst.lastStateIdx === idx) return;
    inst.lastStateIdx = idx;
    $UD.setStateIcon(inst.context, idx, '');
    return;
  }

  if (inst.actionUuid === ACTION_STRIP) {
    const isWide =
      inst.settings.layout === 'wide' ||
      (inst.settings.layout === 'auto' && inst.key === '3_2');
    const rendered = isWide
      ? renderWideStrip(data.strip, { theme: inst.settings.theme })
      : renderMetricCard(data.metric, { theme: inst.settings.theme, encoder: inst.isEncoder });
    const cacheKey = `${rendered.dataUrl}|${rendered.text}`;
    if (!force && inst.lastRenderKey === cacheKey) return;
    inst.lastRenderKey = cacheKey;
    $UD.setBaseDataIcon(inst.context, rendered.dataUrl, inst.isEncoder ? rendered.text : '');
    return;
  }

  if (inst.actionUuid === ACTION_METRIC) {
    const rendered = renderMetricCard(data.metric, {
      theme: inst.settings.theme,
      encoder: inst.isEncoder,
    });
    const cacheKey = `${rendered.dataUrl}|${rendered.text}`;
    if (!force && inst.lastRenderKey === cacheKey) return;
    inst.lastRenderKey = cacheKey;
    $UD.setBaseDataIcon(inst.context, rendered.dataUrl, inst.isEncoder ? rendered.text : '');
  }
}

function refreshAll(force = false) {
  const nowMs = Date.now();
  syncCustomFileSources(nowMs);
  for (const inst of INSTANCES.values()) {
    renderInstance(inst, force, nowMs);
  }
}

function ensureInstance(context, rawSettings = {}) {
  const { uuid, key } = decodeCtx(context);
  const settings = normalizeSettings(rawSettings);
  if (settings.source === 'pomodoro') {
    pomodoro.configure({
      focusMinutes: settings.focusMinutes,
      shortBreakMinutes: settings.shortBreakMinutes,
    });
  }

  let inst = INSTANCES.get(context);
  if (!inst) {
    inst = {
      context,
      actionUuid: uuid || ACTION_METRIC,
      key: key || '',
      isEncoder: ENCODER_KEYS.has(key),
      settings,
      active: true,
      lastStateIdx: null,
      lastRenderKey: null,
    };
    INSTANCES.set(context, inst);
  } else {
    inst.actionUuid = uuid || inst.actionUuid;
    inst.key = key || inst.key;
    inst.isEncoder = ENCODER_KEYS.has(inst.key);
    inst.settings = settings;
  }

  renderInstance(inst, true, Date.now());
  return inst;
}

function openConfiguredApp(appName) {
  if (!appName) return;
  if (process.platform === 'darwin') {
    execFile('open', ['-a', appName], () => {});
  }
}

function handleActionRun(msg) {
  const inst = INSTANCES.get(msg.context) || ensureInstance(msg.context, msg.param || {});
  const { source, channel, actionMode, pressBehavior, appName } = inst.settings;

  if (inst.actionUuid === ACTION_SMART) {
    if (actionMode === 'pomodoro_toggle') {
      pomodoro.toggle();
    } else if (actionMode === 'pomodoro_reset') {
      pomodoro.reset();
    } else if (actionMode === 'ai_approve') {
      $UD.hotkey('Return');
      store.clearChannelAlerts('ai', 'alert');
    } else if (actionMode === 'ai_stop') {
      $UD.hotkey('Esc');
      store.clearChannelAlerts('ai', 'all');
    } else if (actionMode === 'clear_alerts') {
      const ch = source === 'ai' ? 'ai' : channel;
      store.clearChannelAlerts(ch, 'all');
    }
    refreshAll(true);
    return;
  }

  if (pressBehavior === 'none') return;

  if (pressBehavior === 'toggle_pomodoro' || (pressBehavior === 'auto' && source === 'pomodoro')) {
    pomodoro.toggle();
    refreshAll(true);
    return;
  }

  if (pressBehavior === 'clear' || pressBehavior === 'auto') {
    if (source === 'ai') {
      if (appName) openConfiguredApp(appName);
      store.clearChannelAlerts('ai', 'done_or_error');
    } else if (source === 'webhook') {
      store.clearChannelAlerts(channel, 'done_or_error');
    }
    refreshAll(true);
  }
}

const httpSrv = createLiveDeckServer({
  store,
  pomodoro,
  integrations,
  port: HTTP_PORT,
  version: '1.0.0',
  onUpdate: (channel) => {
    if (channel === 'ai') lastAiHttpEventMs = Date.now();
    refreshAll(true);
  },
});

httpSrv.start().then((res) => {
  if (res.ok) {
    log(`HTTP API listening at http://127.0.0.1:${res.port}`);
  } else {
    log(`HTTP API failed to bind port ${HTTP_PORT}: ${res.error}`);
  }
});

$UD.connect(PLUGIN_UUID);

$UD.onConnected(() => {
  log('Connected to Ulanzi Studio:', PLUGIN_UUID);
  refreshAll(true);
});

setInterval(() => refreshAll(false), 300);

$UD.onAdd((msg) => {
  ensureInstance(msg.context, msg.param || {});
});

$UD.onParamFromApp((msg) => {
  ensureInstance(msg.context, msg.param || {});
});

$UD.onParamFromPlugin((msg) => {
  ensureInstance(msg.context, msg.param || {});
});

$UD.onDidReceiveSettings((msg) => {
  ensureInstance(msg.context, msg.settings || msg.param || {});
});

$UD.onRun((msg) => handleActionRun(msg));
$UD.onDialDown((msg) => handleActionRun(msg));

$UD.onDialRotateRight((msg) => {
  const inst = INSTANCES.get(msg.context);
  if (inst?.settings.source === 'pomodoro') {
    pomodoro.configure({ focusMinutes: pomodoro.focusMinutes + 5 });
    refreshAll(true);
  }
});

$UD.onDialRotateLeft((msg) => {
  const inst = INSTANCES.get(msg.context);
  if (inst?.settings.source === 'pomodoro') {
    pomodoro.configure({ focusMinutes: Math.max(5, pomodoro.focusMinutes - 5) });
    refreshAll(true);
  }
});

$UD.onSetActive((msg) => {
  const inst = INSTANCES.get(msg.context);
  if (!inst) return;
  inst.active = !!msg.active;
  if (inst.active) {
    renderInstance(inst, true, Date.now());
  }
});

$UD.onClear((msg) => {
  if (!Array.isArray(msg.param)) return;
  for (const item of msg.param) {
    INSTANCES.delete(item.context);
  }
});

$UD.onError((err) => log('socket error', err));
$UD.onClose(() => log('socket closed'));

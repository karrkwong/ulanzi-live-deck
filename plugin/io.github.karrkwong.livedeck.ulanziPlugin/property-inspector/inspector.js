const API_BASE = 'http://127.0.0.1:48231';

const ACTION_BADGES = {
  'io.github.karrkwong.livedeck.lamp': 'STATUS LAMP',
  'io.github.karrkwong.livedeck.metric': 'METRIC CARD',
  'io.github.karrkwong.livedeck.strip': 'WIDE STRIP',
  'io.github.karrkwong.livedeck.action': 'SMART ACTION',
};

let currentSettings = {
  source: 'pomodoro',
  channel: 'default',
  theme: 'midnight',
  glowPolicy: 'smart',
  actionMode: 'pomodoro_toggle',
  pressBehavior: 'auto',
  layout: 'auto',
  filePath: '',
  focusMinutes: 25,
  shortBreakMinutes: 5,
  appName: '',
};

let currentUuid = '';

function el(id) {
  return document.getElementById(id);
}

async function apiFetch(path, opts = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  return res.json();
}

function updateWebhookSnippet() {
  const ch = (el('channel').value || 'default').trim() || 'default';
  let endpoint = '/api/status';
  let payload = { channel: ch, state: 'alert', title: 'MEETING', subtitle: 'Starting soon' };
  if (currentUuid.endsWith('.metric')) {
    endpoint = '/api/metric';
    payload = { channel: ch, title: 'BUILD', value: '92%', percent: 92, subLeft: 'main', subRight: 'passing' };
  } else if (currentUuid.endsWith('.strip')) {
    endpoint = '/api/strip';
    payload = { channel: ch, title: 'DEPLOY', hero: '02:15', subText: 'pushing artifact', rightLabel: 'STAGE', rightValue: 'PROD', progress: 0.72 };
  }
  el('webhook-snippet').textContent = `curl -X POST ${API_BASE}${endpoint} \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(payload)}'`;
}

function syncVisibility() {
  const src = el('source').value;
  el('panel-pomodoro').classList.toggle('hidden', src !== 'pomodoro');
  el('panel-ai').classList.toggle('hidden', src !== 'ai');
  el('panel-webhook').classList.toggle('hidden', src !== 'webhook');
  el('panel-file').classList.toggle('hidden', src !== 'file');

  const isLampOrAction = currentUuid.endsWith('.lamp') || currentUuid.endsWith('.action');
  const isAction = currentUuid.endsWith('.action');
  const isStrip = currentUuid.endsWith('.strip');

  el('field-glow').classList.toggle('hidden', !isLampOrAction);
  el('field-theme').classList.toggle('hidden', isLampOrAction);
  el('field-action-mode').classList.toggle('hidden', !isAction);
  el('field-press-behavior').classList.toggle('hidden', isAction);
  el('field-strip-layout').classList.toggle('hidden', !isStrip);

  updateWebhookSnippet();
  if (src === 'ai') refreshIntegrations();
  if (src === 'pomodoro') refreshLiveState();
}

function applySettings(settings) {
  currentSettings = { ...currentSettings, ...(settings || {}) };
  if (currentSettings.source) el('source').value = currentSettings.source;
  el('channel').value = currentSettings.channel || 'default';
  el('theme').value = currentSettings.theme || 'midnight';
  el('glowPolicy').value = currentSettings.glowPolicy || 'smart';
  el('actionMode').value = currentSettings.actionMode || 'pomodoro_toggle';
  el('pressBehavior').value = currentSettings.pressBehavior || 'auto';
  el('layout').value = currentSettings.layout || 'auto';
  el('filePath').value = currentSettings.filePath || '';
  el('focusMinutes').value = currentSettings.focusMinutes || 25;
  el('shortBreakMinutes').value = currentSettings.shortBreakMinutes || 5;
  el('appName').value = currentSettings.appName || '';
  syncVisibility();
}

function collectAndSave() {
  currentSettings = {
    ...currentSettings,
    source: el('source').value,
    channel: (el('channel').value || 'default').trim() || 'default',
    theme: el('theme').value,
    glowPolicy: el('glowPolicy').value,
    actionMode: el('actionMode').value,
    pressBehavior: el('pressBehavior').value,
    layout: el('layout').value,
    filePath: el('filePath').value.trim(),
    focusMinutes: Math.max(1, Number(el('focusMinutes').value) || 25),
    shortBreakMinutes: Math.max(1, Number(el('shortBreakMinutes').value) || 5),
    appName: el('appName').value.trim(),
  };
  $UD.setSettings(currentSettings);
  syncVisibility();
}

async function checkEngineHealth() {
  try {
    const data = await apiFetch('/api/health');
    if (data?.ok) {
      el('engine-dot').className = 'dot online';
      el('engine-label').textContent = `Live Deck Online (:${data.port})`;
      return true;
    }
  } catch {
    // ignore
  }
  el('engine-dot').className = 'dot offline';
  el('engine-label').textContent = 'Plugin Engine Offline';
  return false;
}

async function refreshLiveState() {
  try {
    const data = await apiFetch('/api/state');
    if (data?.ok && data.pomodoro) {
      const p = data.pomodoro;
      el('pomo-clock').textContent = p.metric?.value || '--:--';
      el('pomo-phase').textContent = `${p.phase.toUpperCase()} · ${p.completedSessions} session(s) completed`;
    }
  } catch {
    // ignore
  }
}

async function refreshIntegrations() {
  const container = el('ai-tools-list');
  try {
    const data = await apiFetch('/api/integrations');
    if (!data?.ok || !Array.isArray(data.integrations)) {
      container.innerHTML = '<div class="hint">Unable to query local integrations.</div>';
      return;
    }
    container.innerHTML = '';
    for (const item of data.integrations) {
      const card = document.createElement('div');
      card.className = 'tool-card';

      const statusBadge = item.installed
        ? '<span class="badge ok">Connected</span>'
        : item.dirExists
          ? '<span class="badge warn">Detected</span>'
          : '<span class="badge">Not Found</span>';

      card.innerHTML = `
        <div class="tool-head">
          <span class="tool-name">${item.name}</span>
          ${statusBadge}
        </div>
        <div class="tool-path">${item.configPath}</div>
        <div class="btn-row">
          <button type="button" class="${item.installed ? '' : 'primary'}" data-action="install" data-tool="${item.id}">
            ${item.installed ? 'Re-sync Hook' : 'One-Click Setup'}
          </button>
          ${item.installed ? `<button type="button" class="danger" data-action="uninstall" data-tool="${item.id}">Remove</button>` : ''}
        </div>
      `;
      container.appendChild(card);
    }

    container.querySelectorAll('button[data-tool]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tool = btn.getAttribute('data-tool');
        const action = btn.getAttribute('data-action');
        btn.disabled = true;
        try {
          await apiFetch(`/api/integrations/${tool}/${action}`, { method: 'POST', body: '{}' });
        } finally {
          await refreshIntegrations();
        }
      });
    });
  } catch {
    container.innerHTML = '<div class="hint">Start Ulanzi Live Deck engine to enable one-click setup.</div>';
  }
}

$UD.connect();

$UD.onConnected(() => {
  document.querySelector('.udpi-wrapper').classList.remove('hidden');
  currentUuid = $UD.uuid || '';
  el('widget-badge').textContent = ACTION_BADGES[currentUuid] || 'LIVE DECK';
  $UD.getSettings();
  checkEngineHealth().then((online) => {
    if (online) {
      refreshLiveState();
      refreshIntegrations();
    }
  });
});

$UD.onParamFromPlugin((msg) => applySettings(msg?.payload || msg?.param || {}));
$UD.onParamFromApp((msg) => applySettings(msg?.payload || msg?.param || {}));

['source', 'theme', 'glowPolicy', 'actionMode', 'pressBehavior', 'layout'].forEach((id) => {
  el(id).addEventListener('change', collectAndSave);
});
['channel', 'filePath', 'focusMinutes', 'shortBreakMinutes', 'appName'].forEach((id) => {
  el(id).addEventListener('change', collectAndSave);
});
el('channel').addEventListener('input', updateWebhookSnippet);

el('btn-pomo-toggle').addEventListener('click', async () => {
  collectAndSave();
  await apiFetch('/api/pomodoro', {
    method: 'POST',
    body: JSON.stringify({
      action: 'toggle',
      focusMinutes: Number(el('focusMinutes').value) || 25,
      shortBreakMinutes: Number(el('shortBreakMinutes').value) || 5,
    }),
  });
  refreshLiveState();
});

el('btn-pomo-reset').addEventListener('click', async () => {
  collectAndSave();
  await apiFetch('/api/pomodoro', {
    method: 'POST',
    body: JSON.stringify({
      action: 'reset',
      focusMinutes: Number(el('focusMinutes').value) || 25,
      shortBreakMinutes: Number(el('shortBreakMinutes').value) || 5,
    }),
  });
  refreshLiveState();
});

el('btn-pomo-skip').addEventListener('click', async () => {
  await apiFetch('/api/pomodoro', { method: 'POST', body: JSON.stringify({ action: 'skip' }) });
  refreshLiveState();
});

el('btn-test-signal').addEventListener('click', async () => {
  const ch = (el('channel').value || 'default').trim() || 'default';
  await apiFetch('/api/test', {
    method: 'POST',
    body: JSON.stringify({ channel: ch, durationMs: 5000 }),
  });
  el('webhook-toast').textContent = `Sent 5s test alert to channel "${ch}".`;
  setTimeout(() => { el('webhook-toast').textContent = ''; }, 3500);
});

el('btn-copy-snippet').addEventListener('click', async () => {
  const txt = el('webhook-snippet').textContent;
  try {
    await navigator.clipboard.writeText(txt);
    el('webhook-toast').textContent = 'Copied curl command to clipboard.';
    setTimeout(() => { el('webhook-toast').textContent = ''; }, 2500);
  } catch {
    el('webhook-toast').textContent = 'Copy manually from the box above.';
  }
});

setInterval(() => {
  if (el('source').value === 'pomodoro') {
    refreshLiveState();
  }
}, 1000);

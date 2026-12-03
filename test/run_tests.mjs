import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(TEST_DIR, '..');
const PLUGIN_DIR = path.join(ROOT_DIR, 'plugin', 'io.github.karrkwong.livedeck.ulanziPlugin');
const CODE_DIR = path.join(PLUGIN_DIR, 'plugin');

const { PomodoroEngine } = await import(path.join(CODE_DIR, 'pomodoro.js'));
const { StateStore } = await import(path.join(CODE_DIR, 'store.js'));
const { renderMetricCard, renderWideStrip } = await import(path.join(CODE_DIR, 'renderer.js'));
const { IntegrationManager } = await import(path.join(CODE_DIR, 'integrations.js'));
const { createLiveDeckServer } = await import(path.join(CODE_DIR, 'http_server.js'));
const { FileFeedWatcher, normalizeCustomFilePayload } = await import(path.join(CODE_DIR, 'file_watcher.js'));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. Manifest & asset integrity
await test('manifest UUID segments and asset integrity', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.UUID.split('.').length, 4, 'Plugin UUID must have 4 dot-segments');
  assert.equal(manifest.Actions.length, 4);

  const paths = [manifest.Icon, manifest.CategoryIcon, manifest.CodePath];
  for (const act of manifest.Actions) {
    assert.equal(act.UUID.split('.').length, 5, `Action UUID must have 5 segments: ${act.UUID}`);
    paths.push(act.Icon, act.PropertyInspectorPath);
    for (const st of act.States) paths.push(st.Image);
  }
  for (const rel of paths) {
    const full = path.join(PLUGIN_DIR, rel);
    assert.ok(fs.existsSync(full), `Missing file referenced in manifest: ${rel}`);
    if (full.endsWith('.gif')) {
      const sz = fs.statSync(full).size;
      assert.ok(sz > 1000 && sz < 250 * 1024, `GIF out of size bounds: ${rel} (${sz})`);
    }
  }
});

// 2. Pomodoro lifecycle
await test('PomodoroEngine full lifecycle (start, pause, complete -> alert, skip, reset, configure)', () => {
  const p = new PomodoroEngine({ focusMinutes: 25, shortBreakMinutes: 5 });
  const t0 = 1_000_000;
  let snap = p.getSnapshot(t0);
  assert.equal(snap.phase, 'idle');
  assert.equal(snap.state, 'idle');
  assert.equal(snap.metric.value, '25:00');

  p.toggle(t0);
  snap = p.getSnapshot(t0 + 60_000);
  assert.equal(snap.phase, 'focus');
  assert.equal(snap.running, true);
  assert.equal(snap.state, 'running');
  assert.equal(snap.metric.value, '24:00');

  p.toggle(t0 + 60_000); // pause
  snap = p.getSnapshot(t0 + 120_000);
  assert.equal(snap.running, false);
  assert.equal(snap.state, 'idle');
  assert.equal(snap.metric.value, '24:00');

  p.toggle(t0 + 120_000); // resume
  snap = p.getSnapshot(t0 + 120_000 + 25 * 60_000); // complete
  assert.equal(snap.phase, 'finished');
  assert.equal(snap.state, 'alert');
  assert.equal(snap.completedSessions, 1);

  p.toggle(t0 + 3_000_000); // start break
  snap = p.getSnapshot(t0 + 3_000_000);
  assert.equal(snap.phase, 'break');
  assert.equal(snap.state, 'done');

  p.skip(t0 + 3_010_000);
  assert.equal(p.phase, 'focus');

  p.reset();
  p.configure({ focusMinutes: 15 });
  assert.equal(p.getSnapshot().metric.value, '15:00');
});

// 3. StateStore rollup, TTL expiry, and 1500ms approval escalation
await test('StateStore multi-channel rollup, TTL expiry, and 1500ms escalation', () => {
  const store = new StateStore({ escalateMs: 1500 });
  const now = 5_000_000;

  store.setStatus('meeting', { state: 'alert', title: 'MEETING', ttlMs: 3000 }, now);
  assert.equal(store.getChannelState('meeting', now + 1000), 'alert');
  assert.equal(store.getChannelState('meeting', now + 3500), 'idle');

  // AI approval-gated tool escalation
  store.ingestAiHookEvent({ source: 'claude_code', conversationId: 's1', kind: 'pre_tool', toolName: 'Bash' }, now);
  assert.equal(store.getChannelState('ai', now + 500), 'running');
  assert.equal(store.getChannelState('ai', now + 1600), 'alert');

  // Done + running rollup: running takes precedence over done, alert takes precedence over all
  store.ingestAiHookEvent({ source: 'claude_code', conversationId: 's2', kind: 'done' }, now + 1700);
  assert.equal(store.getChannelState('ai', now + 1700), 'alert');

  store.clearChannelAlerts('ai', 'alert', now + 1800);
  assert.equal(store.getChannelState('ai', now + 1800), 'running');
});

// 4. Renderer outputs crisp SVG & dataUrls
await test('Renderer produces valid 200x200 Metric Card, Encoder tile, and 458x196 Wide Strip SVGs', () => {
  const metric = renderMetricCard(
    { title: 'FOCUS', value: '24:15', percent: 35, subLeft: 'Round 1', subRight: 'Running', status: 'running' },
    { theme: 'ocean', encoder: false }
  );
  assert.ok(metric.svg.includes('viewBox="0 0 200 200"'));
  assert.ok(!metric.svg.includes('"Segoe UI"'), 'Nested double quotes break XML attributes');
  assert.ok(metric.dataUrl.startsWith('data:image/svg+xml;base64,'));

  const enc = renderMetricCard(
    { title: 'BUILD', value: '96%', percent: 96, subLeft: 'main', subRight: 'ok', status: 'done' },
    { theme: 'emerald', encoder: true }
  );
  assert.equal(enc.text, '96%');

  const strip = renderWideStrip(
    {
      title: 'FOCUS TIMER',
      hero: '21:40',
      subText: 'focusing · press pause',
      rightLabel: 'ENDS AT',
      rightValue: '10:30',
      rightSub: '#1 · 13%',
      progress: 0.13,
      accent: '#38BDF8',
    },
    { theme: 'midnight' }
  );
  assert.ok(strip.svg.includes('viewBox="0 0 458 196"'));
  assert.ok(strip.dataUrl.startsWith('data:image/svg+xml;base64,'));

  const previewDir = '/tmp/ulanzi-live-deck-preview';
  fs.mkdirSync(previewDir, { recursive: true });
  fs.writeFileSync(path.join(previewDir, 'metric_sample.svg'), metric.svg, 'utf8');
  fs.writeFileSync(path.join(previewDir, 'strip_sample.svg'), strip.svg, 'utf8');
});

// 5. FileFeedWatcher & custom JSON normalization
await test('FileFeedWatcher reads and normalizes flat and nested custom JSON files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-deck-file-'));
  const feedPath = path.join(tmpDir, 'feed.json');
  fs.writeFileSync(feedPath, JSON.stringify({ state: 'running', title: 'RENDER', value: '68%', percent: 68 }), 'utf8');

  const fw = new FileFeedWatcher();
  const r1 = fw.readJsonCached(feedPath);
  assert.equal(r1.ok, true);
  assert.equal(r1.changed, true);
  const norm = normalizeCustomFilePayload(r1.data);
  assert.equal(norm.status.state, 'running');
  assert.equal(norm.metric.percent, 68);
  assert.equal(norm.strip.progress, 0.68);

  const r2 = fw.readJsonCached(feedPath);
  assert.equal(r2.ok, true);
  assert.equal(r2.changed, false);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// 6. Integrations (Antigravity, Claude Code, Cursor) in isolated temp HOME
await test('IntegrationManager installs, detects, stays idempotent, preserves existing hooks, and uninstalls cleanly', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'live-deck-home-'));
  try {
    // Pre-populate existing hooks in each tool
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(fakeHome, '.gemini', 'config', 'hooks.json'),
      JSON.stringify({ hooks: { SessionStart: [{ command: 'echo existing-agy' }] } }, null, 2)
    );

    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.writeFileSync(
      path.join(fakeHome, '.claude', 'settings.json'),
      JSON.stringify({ theme: 'dark', hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo existing-cc' }] }] } }, null, 2)
    );

    fs.mkdirSync(path.join(fakeHome, '.cursor'), { recursive: true });
    fs.writeFileSync(
      path.join(fakeHome, '.cursor', 'hooks.json'),
      JSON.stringify({ version: 1, hooks: { stop: [{ command: 'echo existing-cursor' }] } }, null, 2)
    );

    const mgr = new IntegrationManager({
      homeDir: fakeHome,
      nodePath: process.execPath,
      hookScriptPath: path.join(CODE_DIR, 'hook_runner.mjs'),
    });

    const before = mgr.detectAll();
    assert.equal(before.every((x) => !x.installed), true);

    for (const toolId of ['antigravity', 'claude_code', 'cursor']) {
      const r1 = mgr.installTool(toolId);
      assert.equal(r1.ok, true);
      assert.ok(r1.backupPath && fs.existsSync(r1.backupPath), `Backup missing for ${toolId}`);
      assert.equal(r1.status.installed, true);

      // Idempotency check
      const r2 = mgr.installTool(toolId);
      assert.equal(r2.ok, true);
    }

    const agyCfg = JSON.parse(fs.readFileSync(path.join(fakeHome, '.gemini', 'config', 'hooks.json'), 'utf8'));
    assert.equal(agyCfg.hooks.SessionStart.length, 2); // existing + ours once
    assert.equal(agyCfg.hooks.SessionStart[0].command, 'echo existing-agy');
    assert.equal(agyCfg.hooks.PreToolUse.length, 1);
    assert.equal(agyCfg.hooks.PreToolUse[0].matcher, '.*');

    const ccCfg = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude', 'settings.json'), 'utf8'));
    assert.equal(ccCfg.theme, 'dark');
    assert.equal(ccCfg.hooks.PreToolUse.length, 2);

    const curCfg = JSON.parse(fs.readFileSync(path.join(fakeHome, '.cursor', 'hooks.json'), 'utf8'));
    assert.equal(curCfg.hooks.stop.length, 2);

    // Uninstall preserves original hooks & unrelated settings
    for (const toolId of ['antigravity', 'claude_code', 'cursor']) {
      const u = mgr.uninstallTool(toolId);
      assert.equal(u.ok, true);
      assert.equal(u.status.installed, false);
    }
    const ccAfter = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude', 'settings.json'), 'utf8'));
    assert.equal(ccAfter.theme, 'dark');
    assert.equal(ccAfter.hooks.PreToolUse.length, 1);
    assert.equal(ccAfter.hooks.PreToolUse[0].hooks[0].command, 'echo existing-cc');
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

// 7. Live HTTP Server + Hook Runner end-to-end
await test('HTTP Server + hook_runner.mjs end-to-end API, CORS, error handling, and integration routes', async () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'live-deck-e2e-'));
  const stateDir = path.join(fakeHome, 'state');
  const store = new StateStore();
  const pomodoro = new PomodoroEngine();
  const integrations = new IntegrationManager({ homeDir: fakeHome });
  let updateCount = 0;

  const srv = createLiveDeckServer({
    store,
    pomodoro,
    integrations,
    port: 0, // ephemeral port
    onUpdate: () => {
      updateCount += 1;
    },
  });

  const started = await srv.start();
  assert.equal(started.ok, true);
  const baseUrl = `http://127.0.0.1:${started.port}`;

  try {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);

    const optRes = await fetch(`${baseUrl}/api/status`, { method: 'OPTIONS' });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

    const st = await fetch(`${baseUrl}/api/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'build', state: 'running', title: 'CI' }),
    }).then((r) => r.json());
    assert.equal(st.ok, true);
    assert.equal(store.getChannelState('build'), 'running');

    const mt = await fetch(`${baseUrl}/api/metric`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'build', title: 'CI', value: '88%', percent: 88 }),
    }).then((r) => r.json());
    assert.equal(mt.ok, true);

    const sp = await fetch(`${baseUrl}/api/strip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'build', title: 'DEPLOY', hero: '01:00', progress: 0.5 }),
    }).then((r) => r.json());
    assert.equal(sp.ok, true);

    const pm = await fetch(`${baseUrl}/api/pomodoro`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'start' }),
    }).then((r) => r.json());
    assert.equal(pm.pomodoro.running, true);

    const tst = await fetch(`${baseUrl}/api/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'demo', durationMs: 4000 }),
    }).then((r) => r.json());
    assert.equal(tst.record.state, 'alert');

    const bad = await fetch(`${baseUrl}/api/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(bad.status, 400);

    // hook_runner.mjs async subprocess tests across all 3 AI tools
    function runHook(args, payloadObj) {
      return new Promise((resolve) => {
        const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
        let stderr = '';
        child.stderr.on('data', (d) => { stderr += d; });
        child.on('close', (code) => resolve({ status: code, stderr }));
        child.stdin.end(JSON.stringify(payloadObj));
      });
    }

    const hookScript = path.join(CODE_DIR, 'hook_runner.mjs');
    const agyRes = await runHook(
      [hookScript, '--source=antigravity', `--port=${started.port}`, `--state-dir=${stateDir}`],
      { hookEventName: 'PreInvocation', conversationId: 'conv-a' }
    );
    assert.equal(agyRes.status, 0);
    assert.equal(store.getChannelState('ai'), 'running');

    const ccRes = await runHook(
      [hookScript, '--source=claude_code', `--port=${started.port}`, `--state-dir=${stateDir}`],
      { hook_event_name: 'Notification', session_id: 'conv-cc', notification_type: 'permission_prompt' }
    );
    assert.equal(ccRes.status, 0);
    assert.equal(store.getChannelState('ai'), 'alert');

    const curRes = await runHook(
      [hookScript, '--source=cursor', `--port=${started.port}`, `--state-dir=${stateDir}`],
      { hook_event_name: 'stop', conversation_id: 'conv-cur', status: 'error' }
    );
    assert.equal(curRes.status, 0);

    const fallbackState = JSON.parse(fs.readFileSync(path.join(stateDir, 'state-ai.json'), 'utf8'));
    assert.equal(fallbackState.conversations['conv-a'].status, 'running');
    assert.equal(fallbackState.conversations['conv-cc'].status, 'alert');
    assert.equal(fallbackState.conversations['conv-cur'].status, 'error');
    assert.ok(updateCount >= 5);

    // Integrations API check
    const intInstall = await fetch(`${baseUrl}/api/integrations/cursor/install`, { method: 'POST', body: '{}' }).then((r) => r.json());
    assert.equal(intInstall.ok, true);
    assert.equal(intInstall.status.installed, true);
  } finally {
    await srv.stop();
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

console.log(`\nALL ${passed} TESTS PASSED!`);

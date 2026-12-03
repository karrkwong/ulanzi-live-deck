/**
 * Local loopback HTTP API server (127.0.0.1 only) powering:
 * 1. Open Webhook updates from Shortcuts, curl, build scripts, or custom apps
 * 2. AI Hook fast delivery (/api/hook-event)
 * 3. Property Inspector controls (/api/pomodoro, /api/integrations, /api/test)
 */
import http from 'http';

const MAX_BODY_BYTES = 256 * 1024;

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(Object.assign(err, { statusCode: 400 })));
  });
}

export function createLiveDeckServer({
  store,
  pomodoro,
  integrations,
  onUpdate = () => {},
  port = 48231,
  version = '1.0.0',
}) {
  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        const addr = server.address();
        sendJson(res, 200, {
          ok: true,
          version,
          port: typeof addr === 'object' && addr ? addr.port : port,
          platform: process.platform,
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/state') {
        sendJson(res, 200, {
          ok: true,
          pomodoro: pomodoro.getSnapshot(),
          channels: store.dumpAll(),
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/integrations') {
        sendJson(res, 200, { ok: true, integrations: integrations.detectAll() });
        return;
      }

      if (req.method === 'POST' && pathname.startsWith('/api/integrations/')) {
        const match = pathname.match(/^\/api\/integrations\/([a-z0-9_]+)\/(install|uninstall)$/i);
        if (!match) {
          sendJson(res, 404, { ok: false, error: 'Unknown integration endpoint' });
          return;
        }
        const [, toolId, action] = match;
        const result = action === 'install'
          ? integrations.installTool(toolId)
          : integrations.uninstallTool(toolId);
        sendJson(res, result.ok ? 200 : 400, {
          ...result,
          integrations: integrations.detectAll(),
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/status') {
        const body = await readJsonBody(req);
        const channel = body.channel || 'default';
        const status = store.setStatus(channel, body);
        onUpdate(channel);
        sendJson(res, 200, { ok: true, channel, status });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/metric') {
        const body = await readJsonBody(req);
        const channel = body.channel || 'default';
        const metric = store.setMetric(channel, body);
        onUpdate(channel);
        sendJson(res, 200, { ok: true, channel, metric });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/strip') {
        const body = await readJsonBody(req);
        const channel = body.channel || 'default';
        const strip = store.setStrip(channel, body);
        onUpdate(channel);
        sendJson(res, 200, { ok: true, channel, strip });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/hook-event') {
        const body = await readJsonBody(req);
        const effective = store.ingestAiHookEvent(body);
        onUpdate('ai');
        sendJson(res, 200, { ok: true, effective });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/pomodoro') {
        const body = await readJsonBody(req);
        const action = String(body.action || 'toggle');
        if (body.focusMinutes !== undefined || body.shortBreakMinutes !== undefined) {
          pomodoro.configure(body);
        }
        if (action === 'start') pomodoro.start(body.phase || null);
        else if (action === 'pause') pomodoro.pause();
        else if (action === 'reset') pomodoro.reset();
        else if (action === 'skip') pomodoro.skip();
        else if (action === 'configure') pomodoro.configure(body);
        else pomodoro.toggle();

        onUpdate('pomodoro');
        sendJson(res, 200, { ok: true, pomodoro: pomodoro.getSnapshot() });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/test') {
        const body = await readJsonBody(req);
        const channel = body.channel || 'default';
        const durationMs = Number(body.durationMs) || 5000;
        const record = store.triggerTest(channel, durationMs);
        onUpdate(channel);
        sendJson(res, 200, { ok: true, channel, record });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      const status = Number(err?.statusCode) || 500;
      sendJson(res, status, { ok: false, error: err?.message || 'Internal error' });
    }
  });

  return {
    server,
    start() {
      return new Promise((resolve) => {
        server.once('error', (err) => {
          resolve({ ok: false, error: err?.message || String(err), code: err?.code });
        });
        server.listen(port, '127.0.0.1', () => {
          const addr = server.address();
          resolve({
            ok: true,
            port: typeof addr === 'object' && addr ? addr.port : port,
          });
        });
      });
    },
    stop() {
      return new Promise((resolve) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => resolve());
      });
    },
  };
}

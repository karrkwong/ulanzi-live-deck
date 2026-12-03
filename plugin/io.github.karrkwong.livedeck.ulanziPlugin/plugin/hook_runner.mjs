#!/usr/bin/env node
/**
 * Universal AI Coding Agent Hook Runner for Ulanzi Live Deck.
 * Normalizes lifecycle payloads from Antigravity, Claude Code, and Cursor,
 * sends a fast loopback POST to Live Deck's HTTP server, and atomically updates
 * ~/.ulanzi-live-deck/state-ai.json as a zero-loss fallback.
 * Never exits non-zero so it never disrupts the host AI tool.
 */
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const STALE_MS = 10 * 60 * 1000;
const APPROVAL_TOOLS = new Set([
  'run_command',
  'write_file',
  'edit_file',
  'Bash',
  'Write',
  'Edit',
  'NotebookEdit',
  'MultiEdit',
]);

function parseArgs(argv) {
  const out = {
    source: 'antigravity',
    port: Number(process.env.ULANZI_LIVE_DECK_PORT || 48231),
    stateDir: process.env.ULANZI_LIVE_DECK_STATE_DIR || path.join(os.homedir(), '.ulanzi-live-deck'),
  };
  for (const arg of argv) {
    if (arg.startsWith('--source=')) out.source = arg.slice('--source='.length);
    else if (arg.startsWith('--port=')) out.port = Number(arg.slice('--port='.length)) || out.port;
    else if (arg.startsWith('--state-dir=')) out.stateDir = arg.slice('--state-dir='.length);
  }
  return out;
}

function readStdinSafe(timeoutMs = 150) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve('');
      return;
    }
    let data = '';
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(data);
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    try {
      process.stdin.resume();
    } catch {
      finish();
    }
  });
}

export function normalizeHookPayload(rawPayload, defaultSource = 'antigravity') {
  const p = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
  const source = String(p.source || defaultSource || 'antigravity').toLowerCase();
  const event = String(p.hookEventName || p.hook_event_name || p.event || '').trim();
  const convId = String(p.conversationId || p.conversation_id || p.session_id || 'default');
  const toolName = String(p.toolCall?.name || p.tool_name || '');

  // Default fallback
  let kind = 'running';
  let reason = '';
  let requiresAttention = false;

  if (event === 'SessionStart' || event === 'PreInvocation' || event === 'UserPromptSubmit' || event === 'beforeSubmitPrompt') {
    kind = 'running';
  } else if (event === 'PostInvocation') {
    kind = 'running';
  } else if (event === 'PreToolUse' || event === 'preToolUse') {
    kind = 'pre_tool';
    if (toolName === 'ask_question' || toolName === 'AskUserQuestion') {
      requiresAttention = true;
      reason = toolName;
    }
  } else if (event === 'PostToolUse' || event === 'postToolUse') {
    kind = 'post_tool';
  } else if (event === 'Notification') {
    const ntype = String(p.notification_type || '');
    if (ntype === 'permission_prompt' || ntype === 'idle_prompt' || ntype === 'elicitation_dialog') {
      kind = 'alert';
      reason = ntype;
      requiresAttention = true;
    } else {
      kind = 'running';
    }
  } else if (event === 'Stop' || event === 'stop' || event === 'SubagentStop') {
    const term = String(p.terminationReason || p.status || '').toUpperCase();
    if (term === 'ERROR' || term === 'FAILED') {
      kind = 'error';
      reason = String(p.error || 'error');
    } else if (term === 'USER_CANCELED' || term === 'ABORTED' || term === 'CANCELED') {
      kind = 'idle';
      reason = 'canceled';
    } else {
      kind = 'done';
      reason = 'done';
    }
  }

  return {
    source,
    conversationId: convId,
    event,
    kind,
    toolName,
    reason,
    requiresAttention,
  };
}

function updateFallbackStateFile(stateDir, normalized, nowMs) {
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    const statePath = path.join(stateDir, 'state-ai.json');
    let state = { version: 1, updatedAt: 0, conversations: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.conversations) {
        state = parsed;
      }
    } catch {
      // missing or invalid -> start fresh
    }

    const convs = state.conversations || {};
    for (const [id, c] of Object.entries(convs)) {
      const ts = Number(c?.updatedAt || 0);
      if ((c?.status === 'running' || c?.status === 'alert') && (!ts || nowMs - ts > STALE_MS)) {
        delete convs[id];
      }
    }

    const { conversationId, kind, toolName, reason, requiresAttention, source } = normalized;
    let next = { status: 'running', reason: '', source, pendingTool: null, updatedAt: nowMs };
    if (kind === 'pre_tool') {
      if (requiresAttention) {
        next = { status: 'alert', reason: reason || toolName, source, pendingTool: { name: toolName, since: nowMs }, updatedAt: nowMs };
      } else if (APPROVAL_TOOLS.has(toolName)) {
        next = { status: 'running', reason: toolName, source, pendingTool: { name: toolName, since: nowMs }, updatedAt: nowMs };
      }
    } else if (kind === 'post_tool' || kind === 'running') {
      next = { status: 'running', reason: '', source, pendingTool: null, updatedAt: nowMs };
    } else if (kind === 'alert') {
      next = { status: 'alert', reason: reason || 'attention', source, pendingTool: { name: toolName, since: nowMs }, updatedAt: nowMs };
    } else if (kind === 'done') {
      next = { status: 'done', reason: 'done', source, pendingTool: null, updatedAt: nowMs };
    } else if (kind === 'error') {
      next = { status: 'error', reason: reason || 'error', source, pendingTool: null, updatedAt: nowMs };
    } else if (kind === 'idle') {
      next = { status: 'idle', reason: reason || 'idle', source, pendingTool: null, updatedAt: nowMs };
    }

    convs[conversationId] = next;
    state.conversations = convs;
    state.updatedAt = nowMs;

    const tmp = `${statePath}.tmp.${process.pid}.${nowMs}`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, statePath);
  } catch {
    // non-fatal
  }
}

function postHookEvent(port, payload) {
  return new Promise((resolve) => {
    try {
      const body = JSON.stringify(payload);
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/hook-event',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
          },
          timeout: 250,
        },
        (res) => {
          res.resume();
          resolve();
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve();
      });
      req.on('error', () => resolve());
      req.write(body);
      req.end();
    } catch {
      resolve();
    }
  });
}

async function runCli() {
  const args = parseArgs(process.argv.slice(2));
  const rawInput = await readStdinSafe(150);
  let parsed = {};
  try {
    parsed = rawInput && rawInput.trim() ? JSON.parse(rawInput) : {};
  } catch {
    parsed = {};
  }
  const normalized = normalizeHookPayload(parsed, args.source);
  const nowMs = Date.now();
  updateFallbackStateFile(args.stateDir, normalized, nowMs);
  await postHookEvent(args.port, normalized);
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  runCli().catch(() => {}).finally(() => process.exit(0));
}

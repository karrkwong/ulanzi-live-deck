/**
 * Safe, idempotent One-Click Hook Installer & Detector for Antigravity,
 * Claude Code, and Cursor. Always backs up existing configs and preserves all
 * user-configured hooks.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const HOOK_MARKER = 'hook_runner.mjs';

function quoteArg(p) {
  return `"${String(p).replace(/"/g, '\\"')}"`;
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return { ok: true, data: fallback, exists: false };
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return { ok: true, data: fallback, exists: true };
    return { ok: true, data: JSON.parse(raw), exists: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Invalid JSON', exists: true };
  }
}

function writeAtomic(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

function backupIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${filePath}.bak.${stamp}`;
  fs.copyFileSync(filePath, backupPath);
  return backupPath;
}

function containsMarker(node) {
  if (!node) return false;
  if (typeof node === 'string') return node.includes(HOOK_MARKER);
  if (Array.isArray(node)) return node.some(containsMarker);
  if (typeof node === 'object') return Object.values(node).some(containsMarker);
  return false;
}

function stripMarkerEntries(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.filter((item) => !containsMarker(item));
}

export class IntegrationManager {
  constructor(opts = {}) {
    this.homeDir = opts.homeDir || os.homedir();
    this.nodePath = opts.nodePath || process.execPath;
    this.hookScriptPath = opts.hookScriptPath || path.join(PLUGIN_DIR, 'hook_runner.mjs');
    this.platform = opts.platform || process.platform;
  }

  _commandFor(toolId) {
    return `${quoteArg(this.nodePath)} ${quoteArg(this.hookScriptPath)} --source=${toolId}`;
  }

  _specFor(toolId) {
    if (toolId === 'antigravity') {
      return {
        id: 'antigravity',
        name: 'Antigravity',
        dirPath: path.join(this.homeDir, '.gemini'),
        configPath: path.join(this.homeDir, '.gemini', 'config', 'hooks.json'),
      };
    }
    if (toolId === 'claude_code') {
      return {
        id: 'claude_code',
        name: 'Claude Code',
        dirPath: path.join(this.homeDir, '.claude'),
        configPath: path.join(this.homeDir, '.claude', 'settings.json'),
      };
    }
    if (toolId === 'cursor') {
      return {
        id: 'cursor',
        name: 'Cursor',
        dirPath: path.join(this.homeDir, '.cursor'),
        configPath: path.join(this.homeDir, '.cursor', 'hooks.json'),
      };
    }
    return null;
  }

  detectTool(toolId) {
    const spec = this._specFor(toolId);
    if (!spec) return null;
    const dirExists = fs.existsSync(spec.dirPath);
    const parsed = readJsonSafe(spec.configPath, {});
    const installed = parsed.ok && parsed.exists ? containsMarker(parsed.data?.hooks) : false;
    return {
      id: spec.id,
      name: spec.name,
      configPath: spec.configPath,
      dirExists,
      configExists: parsed.exists,
      parseError: parsed.ok ? null : parsed.error,
      installed,
      command: this._commandFor(spec.id),
    };
  }

  detectAll() {
    return ['antigravity', 'claude_code', 'cursor'].map((id) => this.detectTool(id));
  }

  installTool(toolId) {
    const spec = this._specFor(toolId);
    if (!spec) {
      return { ok: false, error: `Unknown integration: ${toolId}` };
    }
    const parsed = readJsonSafe(spec.configPath, {});
    if (!parsed.ok) {
      return { ok: false, error: `Refusing to modify malformed JSON at ${spec.configPath}: ${parsed.error}` };
    }

    const backupPath = backupIfExists(spec.configPath);
    const data = parsed.data && typeof parsed.data === 'object' ? { ...parsed.data } : {};
    const cmd = this._commandFor(toolId);

    if (toolId === 'antigravity') {
      const hooks = data.hooks && typeof data.hooks === 'object' ? { ...data.hooks } : {};
      for (const ev of ['SessionStart', 'PreInvocation', 'PostInvocation', 'Stop']) {
        hooks[ev] = [...stripMarkerEntries(hooks[ev]), { command: cmd }];
      }
      for (const ev of ['PreToolUse', 'PostToolUse']) {
        hooks[ev] = [
          ...stripMarkerEntries(hooks[ev]),
          { matcher: '.*', hooks: [{ command: cmd }] },
        ];
      }
      data.hooks = hooks;
    } else if (toolId === 'claude_code') {
      const hooks = data.hooks && typeof data.hooks === 'object' ? { ...data.hooks } : {};
      for (const ev of ['UserPromptSubmit', 'Stop']) {
        hooks[ev] = [
          ...stripMarkerEntries(hooks[ev]),
          { hooks: [{ type: 'command', command: cmd }] },
        ];
      }
      for (const ev of ['PreToolUse', 'PostToolUse', 'Notification']) {
        hooks[ev] = [
          ...stripMarkerEntries(hooks[ev]),
          { matcher: '.*', hooks: [{ type: 'command', command: cmd }] },
        ];
      }
      data.hooks = hooks;
    } else if (toolId === 'cursor') {
      if (data.version === undefined) data.version = 1;
      const hooks = data.hooks && typeof data.hooks === 'object' ? { ...data.hooks } : {};
      for (const ev of ['beforeSubmitPrompt', 'preToolUse', 'postToolUse', 'stop']) {
        hooks[ev] = [...stripMarkerEntries(hooks[ev]), { command: cmd }];
      }
      data.hooks = hooks;
    }

    writeAtomic(spec.configPath, data);
    return {
      ok: true,
      backupPath,
      status: this.detectTool(toolId),
    };
  }

  uninstallTool(toolId) {
    const spec = this._specFor(toolId);
    if (!spec) {
      return { ok: false, error: `Unknown integration: ${toolId}` };
    }
    if (!fs.existsSync(spec.configPath)) {
      return { ok: true, backupPath: null, status: this.detectTool(toolId) };
    }
    const parsed = readJsonSafe(spec.configPath, {});
    if (!parsed.ok) {
      return { ok: false, error: `Refusing to modify malformed JSON at ${spec.configPath}: ${parsed.error}` };
    }

    const backupPath = backupIfExists(spec.configPath);
    const data = parsed.data && typeof parsed.data === 'object' ? { ...parsed.data } : {};
    if (data.hooks && typeof data.hooks === 'object') {
      const cleaned = {};
      for (const [ev, list] of Object.entries(data.hooks)) {
        const remaining = stripMarkerEntries(list);
        if (remaining.length > 0) {
          cleaned[ev] = remaining;
        }
      }
      if (Object.keys(cleaned).length > 0) {
        data.hooks = cleaned;
      } else if (toolId === 'claude_code') {
        delete data.hooks;
      } else {
        data.hooks = {};
      }
    }

    writeAtomic(spec.configPath, data);
    return {
      ok: true,
      backupPath,
      status: this.detectTool(toolId),
    };
  }
}

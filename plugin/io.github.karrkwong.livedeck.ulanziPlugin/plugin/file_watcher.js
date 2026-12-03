/**
 * Safe local JSON file reader with mtime caching for file-based data sources
 * and AI hook fallback sync (~/.ulanzi-live-deck/state-ai.json).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { normalizeState } from './store.js';

export function resolveUserPath(filePath) {
  const s = String(filePath || '').trim();
  if (!s) return '';
  if (s.startsWith('~/') || s === '~') {
    return path.join(os.homedir(), s.slice(2));
  }
  return path.resolve(s);
}

export class FileFeedWatcher {
  constructor() {
    this.cache = new Map();
  }

  readJsonCached(filePath) {
    const resolved = resolveUserPath(filePath);
    if (!resolved) return { ok: false, reason: 'empty_path' };

    try {
      const st = fs.statSync(resolved);
      if (!st.isFile()) return { ok: false, reason: 'not_a_file' };
      const cached = this.cache.get(resolved);
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
        return { ok: true, changed: false, data: cached.data, mtimeMs: st.mtimeMs };
      }
      const raw = fs.readFileSync(resolved, 'utf8');
      const data = JSON.parse(raw);
      this.cache.set(resolved, { mtimeMs: st.mtimeMs, size: st.size, data });
      return { ok: true, changed: true, data, mtimeMs: st.mtimeMs };
    } catch (err) {
      return { ok: false, reason: err?.code || 'read_error' };
    }
  }
}

export function normalizeCustomFilePayload(data, nowMs = Date.now()) {
  if (!data || typeof data !== 'object') return null;

  if (data.status || data.metric || data.strip) {
    return {
      status: data.status ? { ...data.status, state: normalizeState(data.status.state), source: 'file' } : null,
      metric: data.metric || null,
      strip: data.strip || null,
    };
  }

  // Flat JSON schema convenience: { state, title, value, percent, hero, subLeft, subRight, progress }
  const state = data.state ? normalizeState(data.state) : 'idle';
  const pct = Number.isFinite(Number(data.percent)) ? Number(data.percent) : null;
  return {
    status: {
      state,
      title: String(data.title || 'FILE FEED'),
      subtitle: String(data.subtitle || ''),
      source: 'file',
    },
    metric: {
      title: String(data.title || 'FILE FEED'),
      value: String(data.value ?? (pct !== null ? `${Math.round(pct)}%` : state.toUpperCase())),
      percent: pct,
      subLeft: String(data.subLeft ?? data.subtitle ?? ''),
      subRight: String(data.subRight ?? ''),
      color: data.color ? String(data.color) : null,
      status: state,
      updatedAt: nowMs,
    },
    strip: {
      title: String(data.title || 'FILE FEED'),
      hero: String(data.hero ?? data.value ?? state.toUpperCase()),
      subText: String(data.subText ?? data.subtitle ?? ''),
      rightLabel: String(data.rightLabel ?? ''),
      rightValue: String(data.rightValue ?? ''),
      rightSub: String(data.rightSub ?? ''),
      progress: Number.isFinite(Number(data.progress))
        ? Number(data.progress)
        : pct !== null
          ? Math.max(0, Math.min(1, pct / 100))
          : null,
      accent: data.accent ? String(data.accent) : '#38BDF8',
      updatedAt: nowMs,
    },
  };
}

/**
 * Built-in zero-config Pomodoro / Focus timer engine.
 * Requires no external tools so any user can start using Live Deck immediately.
 */

const MIN_MS = 60_000;

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function formatClock(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatFinishAt(endAtMs) {
  if (!Number.isFinite(endAtMs) || endAtMs <= 0) return '--:--';
  const d = new Date(endAtMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export class PomodoroEngine {
  constructor(opts = {}) {
    this.focusMinutes = clampInt(opts.focusMinutes, 1, 180, 25);
    this.shortBreakMinutes = clampInt(opts.shortBreakMinutes, 1, 60, 5);
    this.longBreakMinutes = clampInt(opts.longBreakMinutes, 1, 90, 15);
    this.longBreakEvery = clampInt(opts.longBreakEvery, 2, 10, 4);

    this.phase = 'idle'; // idle | focus | break | finished
    this.lastWorkPhase = 'focus';
    this.running = false;
    this.totalMs = this.focusMinutes * MIN_MS;
    this.remainingMs = this.totalMs;
    this.endAtMs = null;
    this.completedSessions = 0;
  }

  configure(opts = {}) {
    if (opts.focusMinutes !== undefined) {
      this.focusMinutes = clampInt(opts.focusMinutes, 1, 180, this.focusMinutes);
    }
    if (opts.shortBreakMinutes !== undefined) {
      this.shortBreakMinutes = clampInt(opts.shortBreakMinutes, 1, 60, this.shortBreakMinutes);
    }
    if (opts.longBreakMinutes !== undefined) {
      this.longBreakMinutes = clampInt(opts.longBreakMinutes, 1, 90, this.longBreakMinutes);
    }
    if (opts.longBreakEvery !== undefined) {
      this.longBreakEvery = clampInt(opts.longBreakEvery, 2, 10, this.longBreakEvery);
    }
    if (this.phase === 'idle' && !this.running) {
      this.totalMs = this.focusMinutes * MIN_MS;
      this.remainingMs = this.totalMs;
    }
  }

  _durationForPhase(phase) {
    if (phase === 'break') {
      const isLong = this.completedSessions > 0 && this.completedSessions % this.longBreakEvery === 0;
      return (isLong ? this.longBreakMinutes : this.shortBreakMinutes) * MIN_MS;
    }
    return this.focusMinutes * MIN_MS;
  }

  start(phase = null, nowMs = Date.now()) {
    if (phase === 'focus' || phase === 'break') {
      this.phase = phase;
      this.lastWorkPhase = phase;
      this.totalMs = this._durationForPhase(phase);
      this.remainingMs = this.totalMs;
    } else if (this.phase === 'idle' || this.phase === 'finished') {
      const nextPhase = this.phase === 'finished'
        ? (this.lastWorkPhase === 'focus' ? 'break' : 'focus')
        : 'focus';
      this.phase = nextPhase;
      this.lastWorkPhase = nextPhase;
      this.totalMs = this._durationForPhase(nextPhase);
      this.remainingMs = this.totalMs;
    }
    this.running = true;
    this.endAtMs = nowMs + this.remainingMs;
  }

  pause(nowMs = Date.now()) {
    this.tick(nowMs);
    this.running = false;
    this.endAtMs = null;
  }

  toggle(nowMs = Date.now()) {
    this.tick(nowMs);
    if (this.phase === 'finished') {
      this.start(null, nowMs);
      return;
    }
    if (this.running) {
      this.pause(nowMs);
    } else {
      this.start(null, nowMs);
    }
  }

  reset() {
    this.phase = 'idle';
    this.lastWorkPhase = 'focus';
    this.running = false;
    this.endAtMs = null;
    this.totalMs = this.focusMinutes * MIN_MS;
    this.remainingMs = this.totalMs;
  }

  skip(nowMs = Date.now()) {
    this.tick(nowMs);
    if (this.phase === 'focus' || (this.phase === 'finished' && this.lastWorkPhase === 'focus')) {
      if (this.phase === 'focus') this.completedSessions += 1;
      this.start('break', nowMs);
    } else {
      this.start('focus', nowMs);
    }
  }

  tick(nowMs = Date.now()) {
    if (!this.running || !Number.isFinite(this.endAtMs)) return;
    const rem = this.endAtMs - nowMs;
    if (rem <= 0) {
      this.remainingMs = 0;
      this.running = false;
      this.endAtMs = null;
      if (this.lastWorkPhase === 'focus') {
        this.completedSessions += 1;
      }
      this.phase = 'finished';
    } else {
      this.remainingMs = rem;
    }
  }

  getSnapshot(nowMs = Date.now()) {
    this.tick(nowMs);
    const total = Math.max(1, this.totalMs);
    const elapsedFrac = this.phase === 'idle'
      ? 0
      : Math.max(0, Math.min(1, 1 - this.remainingMs / total));
    const pctDone = Math.round(elapsedFrac * 100);
    const clock = formatClock(this.remainingMs);

    let effectiveState = 'idle';
    let title = 'POMODORO';
    let subLeft = `Round ${this.completedSessions + 1}`;
    let subRight = 'Press to start';
    let hero = clock;
    let stripSub = 'ready to focus';
    let rightLabel = 'SESSION';
    let rightValue = `#${this.completedSessions + 1}`;
    let rightSub = `${this.focusMinutes}m focus`;
    let color = '#60A5FA';

    if (this.phase === 'focus') {
      effectiveState = this.running ? 'running' : 'idle';
      title = this.running ? 'FOCUS' : 'PAUSED';
      subLeft = `${pctDone}%`;
      subRight = this.running ? 'Press to pause' : 'Paused';
      stripSub = this.running ? 'focusing · press pause' : 'paused · press resume';
      rightLabel = this.running ? 'ENDS AT' : 'PAUSED';
      rightValue = this.running ? formatFinishAt(this.endAtMs) : clock;
      rightSub = `#${this.completedSessions + 1} · ${pctDone}%`;
      color = this.running ? '#38BDF8' : '#94A3B8';
    } else if (this.phase === 'break') {
      effectiveState = this.running ? 'done' : 'idle';
      title = this.running ? 'BREAK' : 'PAUSED';
      subLeft = `${pctDone}%`;
      subRight = this.running ? 'Rest & recharge' : 'Paused';
      stripSub = this.running ? 'break time' : 'break paused';
      rightLabel = this.running ? 'RESUME AT' : 'PAUSED';
      rightValue = this.running ? formatFinishAt(this.endAtMs) : clock;
      rightSub = `${this.completedSessions} done · ${pctDone}%`;
      color = '#3ECF6B';
    } else if (this.phase === 'finished') {
      effectiveState = 'alert';
      const nextIsBreak = this.lastWorkPhase === 'focus';
      title = nextIsBreak ? 'BREAK!' : 'FOCUS!';
      hero = '00:00';
      subLeft = `${this.completedSessions} done`;
      subRight = nextIsBreak ? 'Start break' : 'Start focus';
      stripSub = nextIsBreak ? 'done · press for break' : 'done · press for focus';
      rightLabel = 'NEXT';
      rightValue = nextIsBreak ? `${this._durationForPhase('break') / MIN_MS}m` : `${this.focusMinutes}m`;
      rightSub = 'Waiting press';
      color = '#F59E0B';
    }

    return {
      phase: this.phase,
      running: this.running,
      remainingMs: this.remainingMs,
      totalMs: this.totalMs,
      elapsedFrac,
      pctDone,
      completedSessions: this.completedSessions,
      state: effectiveState,
      metric: {
        title,
        value: hero,
        percent: this.phase === 'idle' ? 0 : pctDone,
        subLeft,
        subRight,
        color,
        status: effectiveState,
      },
      strip: {
        title: this.phase === 'break' ? 'BREAK TIMER' : 'FOCUS TIMER',
        hero,
        subText: stripSub,
        rightLabel,
        rightValue,
        rightSub,
        progress: elapsedFrac,
        accent: color,
      },
    };
  }
}

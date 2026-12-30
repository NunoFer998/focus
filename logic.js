// Pure timer logic. `min` is the length of one "minute" in ms (1000 in test mode).
// Minutes of work and break, by mode.
export const lengths = (night) => (night ? { work: 20, break: 20 } : { work: 30, break: 10 });
export const VIDEO_WAIT = 10; // longest wait for an unwatched video

export const dayKey = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const idle = () => ({ phase: 'idle' });

// The timer remembers its mode, so the break matches the block that started it.
export const start = (phase, now, min, night = false) => {
  const dur = { ...lengths(night), video: VIDEO_WAIT }[phase] * min;
  return { phase, dur, endsAt: now + dur, left: null, day: dayKey(now), night };
};

export const remaining = (t, now) => Math.max(0, Math.min(t.dur, t.left ?? t.endsAt - now));
export const pause = (t, now) => ({ ...t, left: remaining(t, now), endsAt: null });
export const resume = (t, now) => ({ ...t, endsAt: now + t.left, left: null });

const credit = (log, day, ms, min) =>
  ms < min ? log : { ...log, [day]: (log[day] || 0) + ms / min };

// Start a work block and note the time since the last session ended (same day only).
// `gaps.last` is that wait, `gaps.prev` the one before it, to compare.
export const startWork = (state, now, min) => {
  const day = dayKey(now);
  const gaps = state.gaps?.day === day ? state.gaps : null;
  const waited = state.idleSince && dayKey(state.idleSince) === day ? now - state.idleSince : null;
  // The day's start time: its first block. A day already worked has no known start.
  const starts = state.starts ?? {};
  const first = !(day in starts) && !state.log[day];
  return {
    ...state,
    starts: first ? { ...starts, [day]: minuteOfDay(now) } : starts,
    startsBefore: starts,
    timer: start('work', now, min, state.night),
    gaps: waited == null ? gaps : { day, last: waited, prev: gaps?.last ?? null },
    gapsBefore: gaps,
  };
};

// Stop early: keep the minutes actually worked.
export const stop = (state, now, min) => {
  const t = state.timer;
  const worked = t.dur - remaining(t, now);
  // A block stopped within a minute was a misclick: it doesn't count as a session.
  if (t.phase === 'work' && worked < min) return { ...state, timer: idle(), gaps: state.gapsBefore, starts: state.startsBefore ?? state.starts };
  const log = t.phase === 'work' ? credit(state.log, t.day, worked, min) : state.log;
  // Only the end of a break starts the wait. Stopping work and restarting isn't one.
  return { ...state, log, timer: idle(), idleSince: t.phase === 'break' ? now : null };
};

// The video is over or skipped: the break starts now.
export const endVideo = (state, now, min) =>
  state.timer.phase === 'video' ? { ...state, timer: start('break', now, min, state.timer.night) } : state;

// Once it plays, the video gets its own length (plus margin) and no more.
// Set once, so a reload gives no extra time; `speedChanged` recalculates it.
export const limitVideo = (state, now, ms, speedChanged = false) =>
  state.timer.phase === 'video' && (speedChanged || !state.timer.limited)
    ? { ...state, timer: { ...state.timer, dur: ms, endsAt: now + ms, limited: true } }
    : state;

// Apply every phase that has ended: work -> (video) -> break -> idle. Safe after a long absence.
export const advance = (state, now, min, hasVideos = false) => {
  let { timer: t, log, idleSince } = state;
  while (t.phase !== 'idle' && t.left == null && now >= t.endsAt) {
    if (t.phase === 'work') {
      log = credit(log, t.day, t.dur, min);
      t = start(hasVideos ? 'video' : 'break', t.endsAt, min, t.night);
    } else if (t.phase === 'video') t = start('break', t.endsAt, min, t.night);
    else {
      idleSince = t.endsAt;
      t = idle();
    }
  }
  return t === state.timer ? state : { ...state, log, timer: t, idleSince };
};

// The last n calendar days, oldest first. Noon avoids daylight-saving surprises.
export const lastDays = (log, now, n) =>
  Array.from({ length: n }, (_, i) => {
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - (n - 1 - i));
    const key = dayKey(date);
    return { key, date, min: log[key] || 0 };
  });

// Consecutive days meeting the goal. An unfinished today doesn't break it.
export const streak = (log, goal, now) => {
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);
  const met = () => (log[dayKey(date)] || 0) >= goal;
  let count = met() ? 1 : 0;
  for (date.setDate(date.getDate() - 1); met(); date.setDate(date.getDate() - 1)) count++;
  return count;
};

// Tasks in the saved order; ones not in it keep their incoming order, after the rest.
export const sortByOrder = (tasks, order) => {
  const rank = (t) => (order.includes(t.id) ? order.indexOf(t.id) : order.length);
  return [...tasks].sort((a, b) => rank(a) - rank(b));
};

// Todoist due dates. A date ending in Z is a fixed-timezone instant; others are local.
export const dueDay = (due) => (due.date.endsWith('Z') ? dayKey(new Date(due.date)) : due.date.slice(0, 10));
export const isOverdue = (due, now) => !!due && dueDay(due) < dayKey(now);
export const isDaily = (due) =>
  !!due?.is_recurring &&
  /^\s*(every!?\s+(day|morning|evening|night)|daily|todos os dias|diariamente)(\s|$)/i.test(due.string);

// The same due, moved to today. A repeat survives only if its text is sent along with the date.
export const todayDue = ({ date, timezone, lang, string, is_recurring }, now) => {
  let moved = dayKey(now) + date.slice(10);
  if (date.endsWith('Z')) {
    const at = new Date(date);
    const today = new Date(now);
    at.setFullYear(today.getFullYear(), today.getMonth(), today.getDate());
    moved = at.toISOString().replace(/\.\d+Z$/, 'Z');
  }
  return { date: moved, timezone, lang, ...(is_recurring && { string, is_recurring }) };
};

export const youtubeId = (url) =>
  url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:\S*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/)?.[1] ?? null;

// Random, with no repeats until every video has played. `random` is in [0, 1).
export const pickVideo = (list, seen, random) => {
  let kept = seen.filter((id) => list.includes(id));
  let pool = list.filter((id) => !kept.includes(id));
  if (!pool.length) {
    pool = list.length > 1 ? list.filter((id) => id !== kept.at(-1)) : list;
    kept = [];
  }
  const id = pool[Math.floor(random * pool.length)];
  return { id, seen: [...kept, id] };
};

// One of the 386 Pokémon up to Emerald, fixed per task for the day.
export const pokemonFor = (taskId, day) =>
  ([...`${taskId} ${day}`].reduce((hash, ch) => Math.imul(hash ^ ch.charCodeAt(0), 16777619), 2166136261) >>> 0) % 386 + 1;

// The same due turned into a daily repeat starting today, keeping any time of day.
export const dailyDue = (due, now) => {
  const moved = todayDue(due, now);
  const at = !moved.date.includes('T') ? '' : moved.date.endsWith('Z')
    ? ` at ${new Date(moved.date).toTimeString().slice(0, 5)}`
    : ` at ${moved.date.slice(11, 16)}`;
  return { ...moved, lang: 'en', string: `every day${at}`, is_recurring: true };
};

// The same due today with the repeat removed.
export const onceDue = (due, now) => {
  const { date, timezone } = todayDue(due, now);
  return { date, timezone, lang: 'en', string: date.slice(0, 10), is_recurring: false };
};

export const duration = (ms) => {
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs} s`;
  const mins = Math.round(secs / 60);
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
};

export const minuteOfDay = (ms) => new Date(ms).getHours() * 60 + new Date(ms).getMinutes();
export const clockTime = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

// The same due, moved to tomorrow (a repeat is kept).
export const tomorrowDue = (due, now) => {
  const date = new Date(now);
  date.setDate(date.getDate() + 1);
  return todayDue(due, date.getTime());
};

export const validLog = (log) =>
  !!log && typeof log === 'object' && !Array.isArray(log) &&
  Object.entries(log).every(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v) && v >= 0);

import * as L from './logic.js';
import * as V from './videos.js';

const fast = new URLSearchParams(location.search).has('fast');
const MIN = fast ? 1000 : 60000;
const KEY = fast ? 'prod-fast' : 'prod';
const $ = (id) => document.getElementById(id);

const load = () => ({ timer: L.idle(), log: {}, goal: 180, ...JSON.parse(localStorage.getItem(KEY) || '{}') });
const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));

// --- alarm: scheduled on the audio clock, so a minimised window still rings on time ---
let audio;
let anchor; // wall-clock time at which the audio clock read zero
const silence = () => { audio?.close(); audio = null; };

function beeps(at) {
  // 5 bursts of 4 beeps, one burst every 2 s: about 10 s of ringing.
  for (let i = 0; i < 20; i++) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const t = audio.currentTime + at + Math.floor(i / 4) * 2 + (i % 4) * 0.3;
    // A square wave at full volume cuts through far better than a soft sine.
    osc.type = 'square';
    osc.frequency.value = i % 2 ? 784 : 1047;
    gain.gain.setValueAtTime(0.9, t);
    gain.gain.setValueAtTime(0.9, t + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.28);
  }
}

function schedule() {
  silence();
  const t = load().timer;
  if (t.phase === 'idle' || t.phase === 'video' || t.left != null) return;
  audio = new AudioContext();
  anchor = Date.now();
  const end = L.remaining(t, Date.now()) / 1000;
  beeps(end);
  // With videos, the break's start isn't known yet; its alarm is set when it starts.
  if (t.phase === 'work' && !V.getVideos().length) beeps(end + (L.lengths(t.night).break * MIN) / 1000);
}

// The audio clock stalls while sound is blocked, the computer sleeps or the output device
// changes, which would ring late. Once it runs again, schedule from the real time left.
function resync() {
  if (audio?.state === 'running' && (Date.now() - anchor) / 1000 - audio.currentTime > 1) schedule();
  $('sound-hint').hidden = audio?.state !== 'suspended';
}

// --- history ---
const fmt = (date, opts) => date.toLocaleDateString('en-GB', opts);
let drawn;

// Rebuilt only when something changed, so hovering and the open table survive each tick.
function renderHistory({ log, goal, starts = {} }) {
  const now = Date.now();
  const n = Number(document.querySelector('[name=range]:checked').value);
  const signature = JSON.stringify([log, goal, starts, n, L.dayKey(now)]);
  if (signature === drawn) return;
  drawn = signature;

  const days = L.lastDays(log, now, n);
  const top = Math.max(goal, ...days.map((d) => d.min)) * 1.15;
  const describe = (d) => `${fmt(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}: ${Math.floor(d.min)} min` +
    (d.key in starts ? `, started ${L.clockTime(starts[d.key])}` : '');

  $('streak').textContent = L.streak(log, goal, now);
  if (document.activeElement !== $('goal')) $('goal').value = goal;
  $('readout').textContent = describe(days.at(-1));
  $('goal-line').style.bottom = `${(goal / top) * 100}%`;
  $('goal-label').textContent = `goal ${goal}`;
  const column = (d, mark) => {
    const col = document.createElement('div');
    col.className = 'col';
    col.tabIndex = 0;
    col.setAttribute('aria-label', describe(d));
    col.onpointerenter = col.onfocus = () => ($('readout').textContent = describe(d));
    if (mark) col.append(mark);
    return col;
  };
  $('bars').replaceChildren(...days.map((d) => {
    const bar = document.createElement('i');
    bar.style.height = `${(d.min / top) * 100}%`;
    return column(d, bar);
  }));

  // Start times: a dot per day on a clock scale, rounded out to whole hours.
  const times = days.filter((d) => d.key in starts).map((d) => starts[d.key]);
  const low = times.length ? Math.floor((Math.min(...times) - 30) / 60) * 60 : 0;
  const high = times.length ? Math.ceil((Math.max(...times) + 30) / 60) * 60 : 0;
  $('starts-high').textContent = times.length ? L.clockTime(high) : 'No start times yet';
  $('starts-low').textContent = times.length ? L.clockTime(Math.max(0, low)) : '';
  $('dots').replaceChildren(...days.map((d) => {
    if (!(d.key in starts)) return column(d);
    const dot = document.createElement('b');
    dot.style.bottom = `${((starts[d.key] - Math.max(0, low)) / (high - Math.max(0, low))) * 100}%`;
    return column(d, dot);
  }));
  $('axis').replaceChildren(...days.map((d, i) => {
    const tick = document.createElement('span');
    if (n === 7) tick.textContent = fmt(d.date, { weekday: 'short' });
    else if ((n - 1 - i) % 7 === 0) tick.textContent = fmt(d.date, { day: 'numeric', month: 'short' });
    return tick;
  }));
  $('dots-axis').replaceChildren(...[...$('axis').children].map((tick) => tick.cloneNode(true)));
  $('rows').replaceChildren(...[...days].reverse().map((d) => {
    const row = document.createElement('tr');
    row.append(...[fmt(d.date, { weekday: 'short', day: 'numeric', month: 'short' }), Math.floor(d.min), d.key in starts ? L.clockTime(starts[d.key]) : '–']
      .map((text) => Object.assign(document.createElement('td'), { textContent: text })));
    return row;
  }));
}

// The wait between sessions: a shorter one than last time is progress.
function renderGap(gaps, running) {
  const show = gaps?.day === L.dayKey(Date.now());
  $('gap').hidden = !show;
  if (!show) return;
  const { last, prev } = gaps;
  $('gap-time').textContent = `${running ? 'Gap before this session' : 'Last gap between sessions'}: ${L.duration(last)}`;
  const change = prev == null ? 0 : Math.round((prev - last) / 1000) * 1000;
  $('gap-change').className = `change ${change > 0 ? 'better' : change < 0 ? 'worse' : ''}`;
  $('gap-change').textContent = prev == null ? '' : !change ? 'same as before'
    : `${change > 0 ? '▲' : '▼'} ${L.duration(Math.abs(change))} ${change > 0 ? 'shorter' : 'longer'}`;
}

// When today began, against the last day that has a start time.
function renderStart(starts = {}) {
  const today = L.dayKey(Date.now());
  $('start-line').hidden = !(today in starts);
  if (!(today in starts)) return;
  const last = Object.keys(starts).filter((day) => day < today).sort().at(-1);
  const change = last ? starts[last] - starts[today] : 0;
  $('start-time').textContent = `Day started at ${L.clockTime(starts[today])}`;
  $('start-change').className = `change ${change > 0 ? 'better' : change < 0 ? 'worse' : ''}`;
  $('start-change').textContent = !last ? '' : !change ? 'same time as last time'
    : `${change > 0 ? '▲' : '▼'} ${L.duration(Math.abs(change) * 60000)} ${change > 0 ? 'earlier' : 'later'}`;
}

// --- rendering ---
function render(s) {
  const t = s.timer;
  const running = t.phase !== 'idle';
  const ms = running ? L.remaining(t, Date.now()) : L.lengths(s.night).work * MIN;
  const secs = Math.ceil((ms / MIN) * 60);
  const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  const label = { idle: 'Ready', work: 'Work', video: 'Video', break: 'Break' }[t.phase] + (t.left != null ? ' (paused)' : '');

  $('clock').textContent = clock;
  if ($('phase').textContent !== label) $('phase').textContent = label;
  document.body.dataset.phase = t.phase;
  document.body.dataset.paused = t.left != null ? 'yes' : '';
  document.title = running ? `${clock} ${label}` : 'Focus';
  $('start').hidden = running;
  const night = running ? t.night : s.night;
  document.body.dataset.night = night ? 'yes' : '';
  $('night').hidden = running;
  // No fiddling with settings during a block, a pause or a break.
  $('settings').hidden = running;
  if (running) $('settings').open = false;
  $('pause').hidden = !running;
  $('pause').textContent = t.left != null ? 'Resume' : 'Pause';
  $('stop').hidden = !running;
  $('stop').textContent = t.phase === 'break' ? 'Skip break' : 'Stop';
  $('today').textContent = Math.floor(s.log[L.dayKey(Date.now())] || 0);
  renderHistory(s);
  renderGap(s.gaps, running);
  renderStart(s.starts);
}

const advance = (s) => L.advance(s, Date.now(), MIN, V.getVideos().length > 0);

// Show the video while the timer is in its video phase, and only then.
function syncVideo(t) {
  if (t.phase === 'video' && V.mode !== 'timer') {
    V.playAfterWork({
      onDone: () => {
        save(L.endVideo(load(), Date.now(), MIN));
        schedule();
        tick();
      },
      onPlaying: (ms, changed) => save(L.limitVideo(load(), Date.now(), ms, changed)),
    }, fast ? 1000 : 10000);
  } else if (t.phase !== 'video' && V.mode === 'timer') V.close();
}

function tick() {
  const before = load();
  const after = advance(before);
  if (after !== before) {
    save(after);
    const was = before.timer.phase;
    const is = after.timer.phase;
    if (was === 'video' && is === 'break') schedule(); // the video hit its time limit
    if (Notification.permission === 'granted' && (was === 'work' || is === 'idle'))
      new Notification(was === 'work' ? 'Work block done. Take a break.' : 'Break over. Press Start when ready.');
  }
  resync();
  render(after);
  syncVideo(after.timer);
}

function act(change) {
  save(change(load()));
  schedule();
  tick();
}

// --- controls ---
$('start').onclick = () => {
  if (Notification.permission === 'default') Notification.requestPermission();
  navigator.storage?.persist();
  act((s) => L.startWork(L.advance(s, Date.now(), MIN), Date.now(), MIN));
};
$('night').onclick = () => act((s) => ({ ...s, night: !s.night }));
$('pause').onclick = () => act((s) => ({
  ...s,
  timer: s.timer.left != null ? L.resume(s.timer, Date.now()) : L.pause(s.timer, Date.now()),
}));
$('stop').onclick = () => act((s) => L.stop(advance(s), Date.now(), MIN));

$('goal').onchange = (e) => {
  const goal = Math.round(Number(e.target.value));
  if (goal >= 1 && goal <= 1440) save({ ...load(), goal });
  else e.target.value = load().goal;
  tick();
};
document.querySelectorAll('[name=range]').forEach((r) => (r.onchange = tick));

$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ log: load().log, goal: load().goal, starts: load().starts, videos: V.getVideos() })], { type: 'application/json' }));
  a.download = `focus-backup-${L.dayKey(Date.now())}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};

$('import').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let log, goal, videos, starts;
  try { ({ log, goal, videos, starts } = JSON.parse(await file.text())); } catch {}
  if (!L.validLog(log)) return alert('That file is not a Focus backup.');
  if (!confirm('Replace your current history and videos with this backup?')) return;
  if (Array.isArray(videos)) V.setVideos(videos.filter((id) => /^[\w-]{11}$/.test(id)));
  const okStarts = L.validLog(starts) && Object.values(starts).every((m) => m < 1440);
  act((s) => ({ ...s, log, starts: okStarts ? starts : {}, goal: goal >= 1 && goal <= 1440 ? goal : s.goal }));
};

// After a reload the browser blocks sound until the first click.
addEventListener('pointerdown', () => { if (audio?.state !== 'running') schedule(); });
// Another tab changed the timer: that tab now owns the alarm.
addEventListener('storage', silence);

// A worker's interval is not slowed down like a hidden page's.
new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 250)']))).onmessage = tick;
tick();
schedule();
if (load().timer.phase === 'idle') V.welcome();
// Left open overnight: the first return of the day gets the welcome too.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && load().timer.phase === 'idle') V.welcome();
});

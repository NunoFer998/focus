import { dayKey, sortByOrder, isDaily, isOverdue, todayDue, pokemonFor, dailyDue, onceDue, tomorrowDue } from './logic.js';

// Today's and overdue Todoist tasks. The token has its own key, so backups never include it.
const API = 'https://api.todoist.com/api/v1';
const KEY = 'prod-todoist';
// Manual order and "worked on it" counts live only here; Todoist isn't changed.
const LOCAL = 'prod-tasks';
const $ = (id) => document.getElementById(id);
const note = (text) => ($('tasks-note').textContent = text);

async function call(path, options) {
  const res = await fetch(API + path, {
    ...options,
    headers: { Authorization: `Bearer ${localStorage.getItem(KEY)}` },
  });
  if (res.status === 401 || res.status === 403) {
    const length = localStorage.getItem(KEY).length;
    throw new Error(`Todoist rejected the token (error ${res.status}). The saved value is ${length} characters long; a Todoist API token is usually 40. Paste it again in Settings.`);
  }
  if (!res.ok) throw new Error(`Todoist error ${res.status}. Try again later.`);
  return res.status === 204 ? null : res.json();
}

const explain = (error) => (error instanceof TypeError ? "Couldn't reach Todoist." : error.message);

async function setDue(tasks, makeDue = todayDue) {
  for (let i = 0; i < tasks.length; i += 100) {
    const batch = tasks.slice(i, i + 100);
    const commands = batch.map((task) => ({
      type: 'item_update',
      uuid: crypto.randomUUID(),
      args: { id: task.id, due: makeDue(task.due, Date.now()) },
    }));
    const body = new URLSearchParams({ commands: JSON.stringify(commands) });
    const { sync_status } = await call('/sync', { method: 'POST', body });
    if (commands.some((c) => sync_status[c.uuid] !== 'ok')) throw new Error('Todoist refused a date change.');
    batch.forEach((task, n) => (task.due = commands[n].args.due));
  }
}

let shown = [];
function showOverdue() {
  const n = $('task-list').querySelectorAll('.late').length;
  $('reschedule').hidden = !n;
  $('reschedule').textContent = `Move ${n} overdue to today`;
}

$('reschedule').onclick = async () => {
  const ids = [...$('task-list').querySelectorAll('.late')].map((el) => el.closest('li').dataset.id);
  $('reschedule').disabled = true;
  let failed = '';
  try {
    await setDue(shown.filter((task) => ids.includes(task.id)));
  } catch (error) {
    failed = explain(error);
  }
  await refresh();
  if (failed) note(failed);
  $('reschedule').disabled = false;
};

const close = (task) => call(`/tasks/${encodeURIComponent(task.id)}/close`, { method: 'POST' });

// Asks before completing. Resolves to the chosen action, or '' when cancelled.
function ask(task, text) {
  const dialog = $('confirm');
  $('confirm-text').textContent = `Complete "${text}"?`;
  $('confirm-forever').hidden = !task.due?.is_recurring;
  $('confirm-tomorrow').hidden = !!task.due?.is_recurring;
  $('confirm-done').textContent = task.due?.is_recurring ? 'Complete this time' : 'Complete';
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
}

// The task's Pokémon jumps in with its animation.
let cheerTimer;
const cheerSprite = (id) => {
  const sprites = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white';
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? `${sprites}/${id}.png` : `${sprites}/animated/${id}.gif`;
};
function cheer(id) {
  const img = $('cheer');
  clearTimeout(cheerTimer);
  img.hidden = true; // hiding and showing restarts the jump
  img.onload = () => {
    img.hidden = false;
    cheerTimer = setTimeout(() => (img.hidden = true), 2600);
  };
  img.src = '';
  img.src = cheerSprite(id);
}

function local() {
  const saved = { order: [], worked: {}, ...JSON.parse(localStorage.getItem(LOCAL) || '{}') };
  const today = dayKey(Date.now());
  return saved.day === today ? saved : { ...saved, day: today, worked: {} };
}
const store = (changes) => localStorage.setItem(LOCAL, JSON.stringify({ ...local(), ...changes }));
const saveOrder = () => store({ order: [...$('task-list').children].map((li) => li.dataset.id) });

let dragged;
$('task-list').ondragover = (e) => {
  if (!dragged) return;
  e.preventDefault();
  const over = e.target.closest('li');
  if (!over || over === dragged) return;
  const { top, height } = over.getBoundingClientRect();
  if (e.clientY < top + height / 2) over.before(dragged);
  else over.after(dragged);
};
$('task-list').ondrop = (e) => e.preventDefault();

const button = (text, label) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, title: label });
  b.setAttribute('aria-label', label);
  return b;
};

// Every page of a Todoist list.
async function all(path) {
  const results = [];
  let cursor = '';
  do {
    const page = await call(`${path}${cursor}`);
    results.push(...page.results);
    cursor = page.next_cursor ? `${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(page.next_cursor)}` : '';
  } while (cursor);
  return results;
}

// Dark enough for white text. Each project keeps the colour it was first given.
const COLORS = ['#b8432f', '#2f6db5', '#2e7d4f', '#8a4fb0', '#a86400', '#0f7c86', '#b03a78', '#5a62c0', '#6b7a1f', '#8a5a3c'];
let projects = new Map();
function projectTag(id) {
  const project = projects.get(id);
  if (!project) return document.createElement('span');
  const inbox = project.inbox_project || project.is_inbox_project;
  const tag = Object.assign(document.createElement('span'), { className: 'project', textContent: inbox ? 'Geral' : project.name });
  if (inbox) return tag;
  const colors = local().colors ?? {};
  if (!(id in colors)) store({ colors: { ...colors, [id]: Object.keys(colors).length % COLORS.length } });
  tag.style.background = COLORS[local().colors[id]];
  return tag;
}

function item(task) {
  const li = document.createElement('li');
  const label = document.createElement('label');
  const box = Object.assign(document.createElement('input'), { type: 'checkbox' });
  // Show Markdown links as their text only.
  const text = task.content.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  label.append(box, ' ' + text);
  const count = document.createElement('small');
  const showCount = () => {
    const n = local().worked[task.id];
    count.textContent = n ? `worked ${n}× today` : '';
  };
  showCount();
  const late = document.createElement('small');
  if (isOverdue(task.due, Date.now())) Object.assign(late, { className: 'late', textContent: 'overdue' });

  const handle = button('⠿', `Move "${text}": drag, or press up and down arrows`);
  handle.className = 'handle';
  handle.onkeydown = (e) => {
    const other = { ArrowUp: li.previousElementSibling, ArrowDown: li.nextElementSibling }[e.key];
    if (!other) return;
    e.preventDefault();
    other[e.key === 'ArrowUp' ? 'before' : 'after'](li);
    handle.focus();
    saveOrder();
  };
  const worked = button('↻ Worked on it', `Worked on "${text}", not finished: move to the end`);
  worked.onclick = async () => {
    // Daily and one-time tasks: complete it so Todoist counts it, then bring it back to today.
    // A one-time task becomes a daily one first.
    const oneOff = !task.due?.is_recurring;
    if (oneOff || isDaily(task.due)) {
      worked.disabled = box.disabled = true;
      let counted = false;
      try {
        if (oneOff) {
          await setDue([task], dailyDue);
          li.classList.remove('special');
          li.querySelector('.badge')?.remove();
        }
        await close(task);
        counted = true;
        await setDue([task]);
        late.remove();
        showOverdue();
        note('');
      } catch (error) {
        note(counted
          ? `"${text}" was completed, but its date didn't move back to today. Change it in Todoist. ${explain(error)}`
          : explain(error));
        return;
      } finally {
        worked.disabled = box.disabled = false;
      }
    }
    const counts = local().worked;
    cheer(monId);
    store({ worked: { ...counts, [task.id]: (counts[task.id] || 0) + 1 } });
    showCount();
    $('task-list').append(li);
    saveOrder();
  };

  const postpone = button('→ Tomorrow', `Move "${text}" to tomorrow`);
  postpone.onclick = async () => {
    postpone.disabled = true;
    try {
      await setDue([task], tomorrowDue);
      li.remove();
      showOverdue();
      note(`"${text}" moved to tomorrow.`);
    } catch (error) {
      postpone.disabled = false;
      note(explain(error));
    }
  };

  li.dataset.id = task.id;
  li.draggable = true;
  li.ondragstart = (e) => {
    dragged = li;
    e.dataTransfer.setData('text/plain', text);
  };
  li.ondragend = () => {
    dragged = null;
    saveOrder();
  };
  const monId = pokemonFor(task.id, dayKey(Date.now()));
  new Image().src = cheerSprite(monId); // loaded ahead, so the pop-up is instant
  const mon = Object.assign(document.createElement('img'), {
    className: 'mon', alt: '', draggable: false,
    src: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iii/emerald/${monId}.png`,
  });
  mon.onerror = () => (mon.style.visibility = 'hidden');
  li.append(handle, mon, label, projectTag(task.project_id), late, count, worked, postpone);
  // One-off tasks stand out with a gym badge; anything that repeats doesn't.
  if (!task.due?.is_recurring) {
    li.classList.add('special');
    const badge = Object.assign(document.createElement('img'), {
      className: 'badge', alt: 'One-time task', title: 'One-time task', draggable: false,
      src: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/${(pokemonFor(task.id, '') % 8) + 1}.png`,
    });
    label.after(badge);
  }
  box.onchange = async () => {
    const choice = await ask(task, text);
    if (!choice) return (box.checked = false);
    box.disabled = true;
    try {
      // forever: drop the repeat first. tomorrow: add a daily one, so closing moves it on.
      if (choice === 'forever') await setDue([task], onceDue);
      if (choice === 'tomorrow') await setDue([task], dailyDue);
      await close(task);
      cheer(monId);
      li.remove();
      showOverdue();
      note($('task-list').children.length ? '' : 'All done for today.');
    } catch (error) {
      box.checked = box.disabled = false;
      note(explain(error));
    }
  };
  return li;
}

let latest = 0;
async function refresh() {
  const connected = !!localStorage.getItem(KEY);
  const run = ++latest;
  $('tasks').hidden = !connected;
  $('disconnect').hidden = !connected;
  if (!connected) return $('task-list').replaceChildren();
  try {
    const [tasks, list] = await Promise.all([
      all(`/tasks/filter?query=${encodeURIComponent('today | overdue')}&limit=200`),
      all('/projects?limit=200').catch(() => []), // without projects the tasks still show
    ]);
    if (run !== latest) return; // a newer refresh or a disconnect won
    projects = new Map(list.map((project) => [project.id, project]));
    // Oldest due first, then highest priority (4 is urgent in the API).
    tasks.sort((a, b) => (a.due?.date || '').localeCompare(b.due?.date || '') || b.priority - a.priority);
    shown = tasks;
    $('task-list').replaceChildren(...sortByOrder(tasks, local().order).map(item));
    showOverdue();
    note(tasks.length ? '' : 'Nothing due today.');
  } catch (error) {
    if (run === latest) note(explain(error));
  }
}

$('token-form').onsubmit = (e) => {
  e.preventDefault();
  const token = $('token').value.trim();
  if (!token) return;
  localStorage.setItem(KEY, token);
  $('token').value = '';
  $('settings').open = false;
  note('Loading…');
  refresh();
};
$('disconnect').onclick = () => {
  localStorage.removeItem(KEY);
  refresh();
};
document.addEventListener('visibilitychange', () => document.hidden || refresh());
refresh();

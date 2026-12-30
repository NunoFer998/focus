// Full-screen video: no controls and a shield over the player, so there's no rewinding.
import { dayKey, pickVideo, youtubeId } from './logic.js';

const KEY = 'prod-videos';
const $ = (id) => document.getElementById(id);
const data = () => ({ list: [], seen: [], ...JSON.parse(localStorage.getItem(KEY) || '{}') });
const store = (changes) => localStorage.setItem(KEY, JSON.stringify({ ...data(), ...changes }));

export const getVideos = () => data().list;
export function setVideos(list) {
  store({ list: [...new Set(list)] });
  renderList();
}

export let mode = null; // 'timer' | 'welcome' | 'preview'
let player, hooks, playing, deadline, timers = [];

const rate = () => (data().double ? 2 : 1);
// Real time left for the rest of the video at the current speed, plus a margin.
const allowance = () => ((player.getDuration() - player.getCurrentTime()) / rate() + 60) * 1000;

function showSpeed() {
  $('video-double').checked = !!data().double;
  $('video-speed').textContent = data().double ? 'Back to 1×' : 'Speed 2×';
}

function setDouble(double) {
  store({ double });
  showSpeed();
  player?.setPlaybackRate?.(rate());
  if (player && playing) hooks?.onPlaying?.(allowance(), true);
}

const api = () =>
  (api.ready ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = resolve;
    const script = Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api' });
    script.onerror = () => {
      api.ready = null;
      script.remove();
      reject();
    };
    document.head.append(script);
  }));

const later = (fn, ms) => timers.push(setTimeout(fn, ms));

export function close() {
  timers.forEach(clearTimeout);
  timers = [];
  clearTimeout(deadline);
  playing = false;
  player?.destroy();
  player = null;
  mode = null;
  if ($('video').open) $('video').close();
}

function finish() {
  const done = hooks?.onDone;
  close();
  done?.();
}

function open(newMode, newHooks) {
  close();
  mode = newMode;
  hooks = newHooks;
  $('video-note').textContent = '';
  $('video-play').hidden = $('video-go').hidden = $('video-speed').hidden = $('video-remove').hidden = true;
  showSpeed();
  $('video-skip').textContent = mode === 'preview' ? 'Close' : 'Skip';
  $('video-box').replaceChildren(Object.assign(document.createElement('div'), { id: 'player' }),
    Object.assign(document.createElement('div'), { className: 'shield' }));
  $('video').showModal();
}

async function load(id) {
  const opened = mode;
  // Shown before playback too, so a blocked video can be removed.
  $('video-remove').textContent = 'Remove from list';
  $('video-remove').hidden = false;
  // Two clicks, so one slip doesn't delete a video.
  $('video-remove').onclick = () => {
    if ($('video-remove').textContent === 'Remove from list') {
      $('video-remove').textContent = 'Click again to remove';
      return;
    }
    setVideos(getVideos().filter((other) => other !== id));
    finish();
  };
  const fail = (text) => {
    $('video-note').textContent = text;
    if (opened !== 'preview') later(finish, 4000);
  };
  try { await api(); } catch { return mode === opened && fail("Couldn't reach YouTube."); }
  if (mode !== opened) return;
  later(() => {
    if (!playing && !$('video-note').textContent) $('video-note').textContent = "The video hasn't started. Try Play, or Skip.";
  }, 15000);
  player = new YT.Player('player', {
    videoId: id,
    playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, iv_load_policy: 3, playsinline: 1 },
    events: {
      onReady: (e) => {
        e.target.getIframe().tabIndex = -1;
        e.target.setPlaybackRate(rate());
        e.target.playVideo();
        // The browser may block sound without a recent click.
        later(() => { $('video-play').hidden = playing; }, 3000);
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.ENDED) return finish();
        if (e.data !== YT.PlayerState.PLAYING) return;
        $('video-play').hidden = true;
        $('video-note').textContent = '';
        $('video-speed').hidden = false;
        if (!playing) hooks?.onPlaying?.(allowance());
        playing = true;
      },
      onError: (e) => fail(`YouTube won't play this video here (error ${e.data}).`),
    },
  });
}

function next() {
  const { list, seen } = data();
  const picked = pickVideo(list, seen, Math.random());
  store({ seen: picked.seen });
  return picked.id;
}

// After a work block: wait for the alarm to finish and for the window to be visible.
export function playAfterWork(newHooks, delay) {
  open('timer', newHooks);
  $('video-note').textContent = 'Work block done. The video starts in a moment.';
  const begin = () => {
    if (mode !== 'timer') return;
    if (document.hidden) return document.addEventListener('visibilitychange', begin, { once: true });
    $('video-note').textContent = '';
    load(next());
  };
  later(begin, delay);
}

// `test` shows the screen on demand and doesn't use up today's.
let testing = false;
export function welcome(test = false) {
  const today = dayKey(Date.now());
  const { list, welcomed } = data();
  if (mode || !list.length || (!test && welcomed === today)) return;
  testing = test;
  // The video also has a time limit here.
  open('welcome', {
    onPlaying: (ms) => {
      clearTimeout(deadline);
      deadline = setTimeout(finish, ms);
    },
  });
  $('video-go').hidden = false;
  $('video-go').onclick = () => {
    $('video-go').hidden = true;
    if (!testing) store({ welcomed: today });
    load(next());
  };
}

$('video-play').onclick = () => player?.playVideo();
$('video-skip').onclick = () => {
  if (mode === 'welcome' && !testing) store({ welcomed: dayKey(Date.now()) });
  finish();
};
$('video').oncancel = (e) => {
  e.preventDefault();
  $('video-skip').click();
};

// --- settings list ---
function renderList() {
  $('video-list').replaceChildren(...getVideos().map((id, i) => {
    const li = document.createElement('li');
    const img = Object.assign(document.createElement('img'), { src: `https://i.ytimg.com/vi/${id}/default.jpg`, alt: `Video ${i + 1}`, width: 80 });
    const test = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Preview' });
    test.onclick = () => {
      open('preview');
      load(id);
    };
    const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Remove' });
    remove.onclick = () => setVideos(getVideos().filter((other) => other !== id));
    li.append(img, test, remove);
    return li;
  }));
}

$('test-welcome').onclick = () => {
  if (!getVideos().length) $('video-form-note').textContent = 'Add a video first.';
  welcome(true);
};
$('video-speed').onclick = () => setDouble(!data().double);
$('video-double').onchange = (e) => setDouble(e.target.checked);
showSpeed();

$('video-form').onsubmit = (e) => {
  e.preventDefault();
  const lines = $('video-links').value.split(/\s+/).filter(Boolean);
  const bad = lines.filter((line) => !youtubeId(line));
  setVideos([...getVideos(), ...lines.map(youtubeId).filter(Boolean)]);
  $('video-links').value = bad.join('\n');
  $('video-form-note').textContent = bad.length
    ? `${bad.length} line(s) left in the box aren't YouTube video links.`
    : `${getVideos().length} video(s) saved.`;
};
renderList();

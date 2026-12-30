// Original GBA-style side-scroller behind the app. The runner moves only while you work.
import { dayKey, pokemonFor } from './logic.js';

const canvas = document.getElementById('scene');
const g = canvas.getContext('2d');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const sunButton = document.getElementById('night');

const MORNING = {
  sky: ['#5aa8e8', '#78bcf0', '#9cd2f8', '#c8e8f8', '#f8e8c0'], sun: '#fff4b0', halo: '#ffffff50', cloud: ['#ffffff', '#d0e4f8'],
  peak: ['#90a0d0', '#7484b8', '#f0f4ff'], sea: ['#3c80c8', '#58a0e0', '#c8ecff'], hill: ['#58a860', '#489450'],
  leaf: ['#286838', '#40904c', '#70c060'], grass: ['#70c048', '#58a838', '#98d860'], path: ['#e8cc88', '#d0ac68', '#f8e4b0'],
};
const DUSK = {
  sky: ['#383070', '#684888', '#b05880', '#e87858', '#f8b860'], sun: '#ffd868', halo: '#ff904050', cloud: ['#f0a8a0', '#a86890'],
  peak: ['#685080', '#503c68', '#e8b0b8'], sea: ['#403870', '#705090', '#f8c080'], hill: ['#385050', '#2c4044'],
  leaf: ['#182830', '#284440', '#487058'], grass: ['#487048', '#385c3c', '#689058'], path: ['#b08868', '#8c6c58', '#d0a878'],
};
const NIGHT = {
  sky: ['#080c24', '#101838', '#182450', '#243468', '#34487c'], sun: '#e8ecff', halo: '#8090d030', cloud: ['#38406c', '#282c54'],
  peak: ['#283058', '#1c2244', '#8890c0'], sea: ['#101c48', '#1c2c60', '#90a8e8'], hill: ['#183440', '#122832'],
  leaf: ['#0c1c24', '#163038', '#285048'], grass: ['#24483c', '#1a362e', '#386050'], path: ['#5c5470', '#453f58', '#787090'],
};
const SKIES = {
  idle: MORNING,
  work: { ...MORNING, sky: ['#2880d8', '#489ce8', '#70b8f0', '#a0d4f8', '#d8f0f8'] },
  break: DUSK,
  video: DUSK,
};

let distance = 0;
let ticks = 0;
const rect = (color, x, y, w = 1, h = 1, to = g) => {
  to.fillStyle = color;
  to.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
const disc = (color, cx, cy, r) => {
  for (let y = -r; y <= r; y++) {
    const half = Math.round(Math.sqrt(r * r - y * y));
    rect(color, cx - half, cy + y, half * 2 + 1);
  }
};
const noise = (i, n) => Math.abs(Math.imul(i + 1013, 2654435761) >> 7) % n;
// Repeats something every `gap` pixels, scrolled at `speed` times the runner's pace.
const repeat = (gap, speed, draw) => {
  const travelled = distance * speed;
  for (let x = -(travelled % gap) - gap, i = Math.floor(travelled / gap) - 1; x < canvas.width + gap; x += gap, i++) draw(x, i);
};

// --- scenery ---
function sky(c, w, horizon) {
  const band = Math.ceil(horizon / c.sky.length);
  c.sky.forEach((color, i) => {
    rect(color, 0, i * band, w, band);
    if (i) for (let x = 0; x < w; x += 2) { // dithered seam
      rect(color, x, i * band - 2);
      rect(color, x + 1, i * band - 4, 1, x % 4 ? 0 : 1);
    }
  });
}

function sun(c, x, y, stars, moon) {
  if (stars) for (let i = 0; i < 60; i++) rect((i + (ticks >> 3)) % 9 ? '#ffffffc0' : '#ffffff50', noise(i, canvas.width), noise(i + 99, canvas.height / 3));
  disc(c.halo, x, y, 30);
  disc(c.halo, x, y, 23);
  disc(c.sun, x, y, 17);
  if (!moon) return disc('#ffffff90', x - 5, y - 5, 5);
  for (const [dx, dy, r] of [[-6, -4, 4], [5, 3, 3], [-1, 8, 2]]) disc('#b8c0e0', x + dx, y + dy, r); // craters
}

function clouds(c, h) {
  repeat(170, 0.06, (x, i) => {
    const y = 18 + noise(i, Math.max(20, h / 4));
    const puffs = [[12, 2, 9], [28, -5, 14], [46, -1, 11], [60, 3, 7]];
    puffs.forEach(([dx, dy, r]) => disc(c.cloud[1], x + dx, y + dy + 3, r));
    puffs.forEach(([dx, dy, r]) => disc(c.cloud[0], x + dx, y + dy, r - 1));
    rect(c.cloud[1], x + 6, y + 10, 58, 2);
  });
}

function mountains(c, horizon) {
  repeat(190, 0.1, (x, i) => {
    const height = 70 + noise(i, 45);
    const snow = 16 + noise(i + 5, 8);
    for (let y = 0; y < height; y++) {
      const half = Math.round(y * 1.25);
      rect(c.peak[0], x + 95 - half, horizon - height + y, half);
      rect(c.peak[1], x + 95, horizon - height + y, half);
      if (y < snow) rect(c.peak[2], x + 95 - half, horizon - height + y, half + (y % 5));
      else if (y < snow + 4) rect(c.peak[2], x + 95 - half + ((y * 7) % Math.max(1, half)), horizon - height + y, 3);
    }
  });
}

function sea(c, w, horizon) {
  rect(c.sea[0], 0, horizon, w, 30);
  rect(c.sea[1], 0, horizon, w, 6);
  for (let i = 0; i < w / 5; i++) {
    const x = (noise(i, w) + w - ((distance * 0.15) % w)) % w;
    rect((i + (ticks >> 2)) % 5 ? c.sea[1] : c.sea[2], x, horizon + 3 + noise(i + 7, 24), 4 + (i % 4));
  }
  repeat(520, 0.2, (x) => { // a small sailing ship
    const bob = (ticks >> 4) % 2;
    const y = horizon + 8 + bob;
    for (let row = 0; row < 26; row++) rect(row % 8 < 4 ? '#f8f8f0' : '#e8e0d0', x + 60 - row / 3, y - 30 + row, 6 + row / 1.6);
    rect('#503828', x + 58, y - 34, 2, 36);
    rect('#d84830', x + 60, y - 34, 8, 4);
    for (let row = 0; row < 8; row++) rect(row < 2 ? '#c08850' : '#784830', x + 40 + row * 1.5, y + row, 48 - row * 3);
  });
}

function hills(c, horizon) {
  rect(c.hill[0], 0, horizon + 30, canvas.width, 16); // land between the sea and the grass
  repeat(120, 0.3, (x, i) => {
    const r = 42 + noise(i, 20);
    for (let y = 0; y < 30; y++) {
      const half = Math.round(Math.sqrt(y / 30) * r * 1.6);
      rect(c.hill[0], x + 60 - half, horizon + 6 + y, half);
      rect(c.hill[1], x + 60, horizon + 6 + y, half);
    }
  });
}

function trees(c, base) {
  repeat(46, 0.55, (x, i) => {
    const mid = x + 20 + noise(i, 10);
    if (noise(i, 3) === 0) { // pine
      rect('#604028', mid - 2, base - 12, 5, 12);
      for (let tier = 0; tier < 3; tier++) for (let y = 0; y < 14; y++) {
        const half = Math.round(y * 0.8) + tier * 2;
        rect(c.leaf[0], mid - half, base - 50 + tier * 11 + y, half * 2 + 1);
        rect(c.leaf[1], mid - half, base - 50 + tier * 11 + y, half);
        if (y === 13) rect(c.leaf[0], mid - half, base - 50 + tier * 11 + y, half * 2 + 1);
      }
      return;
    }
    const r = 13 + noise(i + 3, 5);
    rect('#704830', mid - 3, base - 16, 6, 16);
    rect('#503020', mid + 1, base - 16, 2, 16);
    disc(c.leaf[0], mid, base - 24, r);
    disc(c.leaf[1], mid - 2, base - 27, r - 3);
    disc(c.leaf[2], mid - 5, base - 31, r - 9);
    for (let k = 0; k < 9; k++) rect(c.leaf[k % 2 ? 2 : 0], mid - r + 3 + noise(i * 9 + k, r * 2 - 6), base - 34 + noise(i * 11 + k, 20), 2, 2);
  });
}

function ground(c, w, top, h) {
  rect(c.grass[0], 0, top, w, h - top);
  rect(c.grass[2], 0, top, w, 2);
  repeat(34, 0.8, (x) => { // fence
    rect('#a87848', x, top + 3, 34, 3);
    rect('#885830', x, top + 10, 34, 3);
    rect('#c89860', x + 4, top - 1, 5, 17);
    rect('#885830', x + 7, top - 1, 2, 17);
  });
  rect(c.path[0], 0, top + 24, w, 36);
  rect(c.path[1], 0, top + 24, w, 3);
  rect(c.path[1], 0, top + 58, w, 2);
  repeat(17, 1, (x, i) => {
    rect(c.path[1], x + noise(i, 9), top + 30 + noise(i + 1, 26), 3, 2);
    rect(c.path[2], x + noise(i + 2, 12), top + 29 + noise(i + 3, 26), 2);
    rect(c.grass[0], x + noise(i + 4, 10), top + 23, 4, 3 + noise(i, 3));
    rect(c.grass[1], x + noise(i + 5, 10), top + 58 - noise(i, 3), 3, 4);
  });
  repeat(29, 1.15, (x, i) => { // tufts and flowers below the path
    const y = top + 66 + noise(i, Math.max(1, h - top - 72));
    rect(c.grass[1], x, y, 2, 6);
    rect(c.grass[2], x + 3, y - 2, 2, 8);
    rect(c.grass[1], x + 6, y + 1, 2, 5);
    if (noise(i + 8, 3)) return;
    const petal = ['#f86868', '#f8f8f8', '#f8d030', '#d880f0'][noise(i, 4)];
    rect(petal, x + 14, y, 6, 2);
    rect(petal, x + 16, y - 2, 2, 6);
    rect('#f8a820', x + 16, y, 2, 2);
  });
}

// --- the runner: a different Pokémon each day, animated sprite from the PokeAPI repository ---
const buddy = document.getElementById('buddy');
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white';
buddy.onload = () => (buddy.hidden = false);
buddy.onerror = () => (buddy.hidden = true);

function hero(x, feet, scale, running) {
  const id = pokemonFor('runner', dayKey(Date.now()));
  // A still picture when the system asks for less motion.
  const src = still.matches ? `${SPRITES}/${id}.png` : `${SPRITES}/animated/${id}.gif`;
  if (buddy.getAttribute('src') !== src) buddy.src = src;
  const width = (buddy.naturalWidth || 48) * 1.5;
  const hop = running && ticks % 4 < 2 ? 3 : 0;
  Object.assign(buddy.style, { left: `${x * scale}px`, bottom: `${(canvas.height - feet + hop) * scale}px`, width: `${width * scale}px` });
  rect('#00000030', x + width * 0.2, feet - 3, width * 0.6, 5);
  if (running) for (let i = 0; i < 4; i++) disc('#ffffff90', x - i * 9 - ((ticks * 3) % 9), feet - 2 - (i % 2) * 4, 3 - (i >> 1));
}

function frame() {
  const { phase, paused } = document.body.dataset;
  const running = phase === 'work' && !paused && !still.matches;
  if (running) distance += 4;
  if (!still.matches) ticks++;

  const scale = Math.max(2, Math.round(innerHeight / 400));
  const w = Math.ceil(innerWidth / scale);
  const h = Math.ceil(innerHeight / scale);
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  g.imageSmoothingEnabled = false;

  const night = !!document.body.dataset.night;
  const c = night ? NIGHT : (SKIES[phase] ?? MORNING);
  const top = h - 92; // where the grass starts
  const horizon = top - 44;
  sky(c, w, horizon);
  // In a narrow window the sun moves to the corner, clear of the boxes.
  const sunX = innerWidth > 1060 ? w * 0.84 : w - 22;
  const sunY = c === DUSK ? horizon - 40 : innerWidth > 1060 ? h * 0.14 : 22;
  sun(c, sunX, sunY, night || c === DUSK, night);
  Object.assign(sunButton.style, { left: `${(sunX - 18) * scale}px`, top: `${(sunY - 18) * scale}px`, width: `${36 * scale}px`, height: `${36 * scale}px` });
  clouds(c, h);
  repeat(260, 0.04, (x, i) => { // gulls
    const y = 40 + noise(i + 40, 50);
    const lift = (ticks >> 3) % 2 ? 2 : 0;
    for (const bird of [0, 18]) for (let k = 0; k < 5; k++) {
      rect('#383848', x + bird - k, y + bird / 3 - (k < 3 ? k : 4 - k) - (k > 2 ? lift : 0));
      rect('#383848', x + bird + k, y + bird / 3 - (k < 3 ? k : 4 - k) - (k > 2 ? lift : 0));
    }
  });
  mountains(c, horizon);
  sea(c, w, horizon);
  hills(c, horizon);
  trees(c, top + 2);
  ground(c, w, top, h);
  hero(Math.round(Math.max(4, w * 0.07)), top + 48, scale, running);
}

frame();
setInterval(() => document.hidden || frame(), 70);

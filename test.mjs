import assert from 'node:assert/strict';
import * as L from './logic.js';

const MIN = 60000;
const t0 = new Date(2026, 0, 1, 23, 50).getTime();
const working = { log: {}, timer: L.start('work', t0, MIN) };

// finishing a block logs 30 min on the day it started, then starts the break
const done = L.advance(working, t0 + 30 * MIN, MIN);
assert.deepEqual(done.log, { '2026-01-01': 30 });
assert.equal(done.timer.phase, 'break');
assert.equal(L.advance(done, t0 + 40 * MIN, MIN).timer.phase, 'idle');

// coming back hours later counts the block once, capped at 30
const late = L.advance(working, t0 + 500 * MIN, MIN);
assert.deepEqual(late.log, { '2026-01-01': 30 });
assert.equal(late.timer.phase, 'idle');

// paused time is not counted
const paused = { log: {}, timer: L.pause(working.timer, t0 + 10 * MIN) };
assert.equal(L.advance(paused, t0 + 500 * MIN, MIN), paused);
const resumed = { log: {}, timer: L.resume(paused.timer, t0 + 100 * MIN) };
assert.deepEqual(L.stop(resumed, t0 + 105 * MIN, MIN).log, { '2026-01-01': 15 });

// under a minute is ignored; stopping a break logs nothing more
assert.deepEqual(L.stop(working, t0 + MIN / 2, MIN).log, {});
assert.deepEqual(L.stop(done, t0 + 35 * MIN, MIN).log, { '2026-01-01': 30 });

assert.ok(L.validLog({ '2026-01-01': 12.5 }));
for (const bad of [null, [], { x: 1 }, { '2026-01-01': -1 }, { '2026-01-01': '3' }]) assert.ok(!L.validLog(bad));

// history and streak
const log = { '2026-03-27': 200, '2026-03-28': 180, '2026-03-29': 190, '2026-03-30': 50 };
const now = new Date(2026, 2, 30, 9).getTime(); // spans the European DST change
assert.deepEqual(L.lastDays(log, now, 3).map((d) => d.min), [180, 190, 50]);
assert.equal(L.streak(log, 180, now), 3); // today not met yet: streak still alive
assert.equal(L.streak({ ...log, '2026-03-30': 180 }, 180, now), 4);
assert.equal(L.streak({ '2026-03-28': 180 }, 180, now), 0); // yesterday missed

// manual task order: saved ids first, new tasks after in incoming order
const tasks = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
assert.deepEqual(L.sortByOrder(tasks, ['c', 'gone', 'a']).map((t) => t.id), ['c', 'a', 'b', 'd']);

// Todoist due dates
assert.ok(L.isDaily({ is_recurring: true, string: 'every day at 9am' }));
assert.ok(L.isDaily({ is_recurring: true, string: 'todos os dias' }));
for (const string of ['every weekday', 'every 3 days', 'every other day', 'every monday'])
  assert.ok(!L.isDaily({ is_recurring: true, string }), string);
assert.ok(!L.isDaily({ is_recurring: false, string: 'every day' }) && !L.isDaily(null));
const noon = new Date(2026, 11, 29, 12).getTime();
assert.ok(L.isOverdue({ date: '2026-12-28' }, noon) && !L.isOverdue({ date: '2026-12-29T08:00:00' }, noon));
assert.deepEqual(
  L.todayDue({ date: '2026-12-20T09:00:00', timezone: null, lang: 'en', string: 'every day at 9', is_recurring: true }, noon),
  { date: '2026-12-29T09:00:00', timezone: null, lang: 'en', string: 'every day at 9', is_recurring: true });
assert.deepEqual(L.todayDue({ date: '2026-12-20', timezone: null, lang: 'en', string: '20 Dec', is_recurring: false }, noon),
  { date: '2026-12-29', timezone: null, lang: 'en' });
const fixed = L.todayDue({ date: '2026-12-20T12:00:00Z', timezone: 'Europe/Lisbon' }, noon).date;
assert.match(fixed, /^2026-12-29T\d\d:00:00Z$/);

// video between work and break
const v = L.advance(working, t0 + 30 * MIN, MIN, true);
assert.equal(v.timer.phase, 'video');
assert.deepEqual(v.log, { '2026-01-01': 30 });
assert.equal(L.endVideo(v, t0 + 33 * MIN, MIN).timer.endsAt, t0 + 43 * MIN);
const limited = L.limitVideo(v, t0 + 31 * MIN, 2 * MIN);
assert.equal(L.limitVideo(limited, t0 + 32 * MIN, 9 * MIN), limited); // no second helping
assert.equal(L.limitVideo(limited, t0 + 32 * MIN, 9 * MIN, true).timer.endsAt, t0 + 41 * MIN);
assert.equal(L.advance(limited, t0 + 33 * MIN, MIN, true).timer.phase, 'break');
assert.equal(L.advance(working, t0 + 500 * MIN, MIN, true).timer.phase, 'idle');

for (const url of ['https://youtu.be/M7lc1UVf-VE?si=x', 'https://www.youtube.com/watch?t=3&v=M7lc1UVf-VE',
  'youtube.com/shorts/M7lc1UVf-VE']) assert.equal(L.youtubeId(url), 'M7lc1UVf-VE');
assert.equal(L.youtubeId('https://vimeo.com/123'), null);
assert.deepEqual(L.pickVideo(['a', 'b'], ['a'], 0.9), { id: 'b', seen: ['a', 'b'] });
assert.deepEqual(L.pickVideo(['a', 'b'], ['a', 'b'], 0), { id: 'a', seen: ['a'] }); // not b twice

for (let i = 0; i < 2000; i++) {
  const n = L.pokemonFor(`task${i}`, '2026-12-30');
  assert.ok(Number.isInteger(n) && n >= 1 && n <= 386);
}
assert.equal(L.pokemonFor('a', '2026-12-30'), L.pokemonFor('a', '2026-12-30'));

// converting between one-time and daily
const once = { date: '2026-12-20', timezone: null, lang: 'pt', string: '20 dez', is_recurring: false };
assert.deepEqual(L.dailyDue(once, noon), { date: '2026-12-29', timezone: null, lang: 'en', string: 'every day', is_recurring: true });
assert.equal(L.dailyDue({ ...once, date: '2026-12-20T09:30:00' }, noon).string, 'every day at 09:30');
assert.ok(L.isDaily(L.dailyDue(once, noon)));
assert.deepEqual(L.onceDue({ date: '2026-12-29', timezone: null, lang: 'en', string: 'every day', is_recurring: true }, noon),
  { date: '2026-12-29', timezone: null, lang: 'en', string: '2026-12-29', is_recurring: false });

// night mode: 20 + 20, carried from the work block to its break
const night = { log: {}, timer: L.start('work', t0, MIN, true) };
assert.equal(night.timer.endsAt, t0 + 20 * MIN);
const rest = L.advance(night, t0 + 20 * MIN, MIN);
assert.equal(rest.timer.endsAt, t0 + 40 * MIN);
assert.deepEqual(rest.log, { '2026-01-01': 20 });
const watched = L.advance(night, t0 + 20 * MIN, MIN, true);
assert.equal(L.endVideo(watched, t0 + 22 * MIN, MIN).timer.endsAt, t0 + 42 * MIN);

// gaps between sessions
const s0 = { log: {}, timer: L.idle() };
const first = L.startWork(s0, noon, MIN);
assert.equal(first.gaps, null); // nothing before the first session of the day
const ended = L.advance(first, noon + 40 * MIN, MIN);
assert.equal(ended.idleSince, noon + 40 * MIN);
const second = L.startWork(ended, noon + 50 * MIN, MIN);
assert.deepEqual([second.gaps.last, second.gaps.prev], [10 * MIN, null]);
// skipping the break ends it; stopping work and restarting records no new gap
const onBreak = L.advance(second, noon + 80 * MIN, MIN);
assert.equal(onBreak.timer.phase, 'break');
const skipped = L.stop(onBreak, noon + 82 * MIN, MIN);
assert.equal(skipped.idleSince, noon + 82 * MIN);
const restarted = L.startWork(L.stop(second, noon + 70 * MIN, MIN), noon + 75 * MIN, MIN);
assert.deepEqual([restarted.gaps, restarted.idleSince], [second.gaps, null]);
const third = L.startWork(skipped, noon + 87 * MIN, MIN);
assert.deepEqual([third.gaps.last, third.gaps.prev], [5 * MIN, 10 * MIN]);
const misclick = L.stop(third, noon + 87 * MIN + 1000, MIN);
assert.deepEqual([misclick.gaps, misclick.idleSince], [second.gaps, noon + 82 * MIN]);
assert.equal(L.startWork(ended, noon + 24 * 60 * MIN, MIN).gaps, null); // overnight isn't a gap
assert.deepEqual([L.duration(45000), L.duration(7 * MIN), L.duration(65 * MIN)], ['45 s', '7 min', '1 h 05 min']);

// start of the day and postponing
assert.deepEqual(first.starts, { '2026-12-29': 12 * 60 });
assert.deepEqual(third.starts, first.starts); // later blocks don't move it
assert.deepEqual(L.stop(first, noon + 1000, MIN).starts, {}); // a misclick doesn't set it
assert.deepEqual(L.startWork({ log: { '2026-12-29': 30 }, timer: L.idle() }, noon, MIN).starts, {});
assert.equal(L.clockTime(9 * 60 + 5), '09:05');
assert.deepEqual(L.tomorrowDue({ date: '2026-12-31', timezone: null, lang: 'en', string: 'every day', is_recurring: true }, new Date(2026, 11, 31, 23).getTime()),
  { date: '2027-01-01', timezone: null, lang: 'en', string: 'every day', is_recurring: true });

console.log('ok');

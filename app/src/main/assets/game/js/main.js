/* Wiring: screen state, fixed-step loop, and routing simulation events to sound, haptics and UI. */
import { ROOMS, STEP } from './data.js';
import { Sim, makeInput } from './sim.js';
import { botInput } from './bot.js';
import { Renderer } from './render.js';
import { Sound } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { platform } from './platform.js';
import { loadOptions, saveOptions, loadRecords, saveRecords } from './storage.js';

const RUN_SCREENS = ['playing', 'paused', 'over'];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const options = loadOptions(reduced.matches), records = loadRecords();
const canvas = document.querySelector('#game');
const renderer = new Renderer(canvas), audio = new Sound(options);
const run = new Sim(), demo = new Sim();
const inputs = [makeInput(), makeInput()], demoInputs = [makeInput(), makeInput()];

let state = 'title', mode = 'solo', roomIndex = 0, settingsFrom = 'title';
let last = performance.now(), acc = 0, frames = 0, hudAt = 0, pulseAt = 0, coast = 0;
let before = { best: 0, wave: 0 }, place = {}, hold = 0, holdShown = 0;
const HOLD = 1.35; // seconds of countdown after a resume
/* Quality governor: if frames keep arriving late, drop the glows and then the backing resolution.
   It only ever steps down, so a struggling phone settles instead of oscillating. */
const QUALITY = [{ res: 1, lights: true }, { res: .75, lights: false }, { res: .5, lights: false }];
let quality = 0, slow = 0;
/* Native shell pause (iOS Control Center or app switcher): the page stays visible, so hold the arena frame. */
let shellPaused = false, shellDraw = false;
function govern(elapsed) {
  if (elapsed >= .1) return; // a stall (app switch, GC, re-bake), not a slow device
  slow = elapsed > .024 ? slow + 2 : Math.max(0, slow - 1);
  if (slow > 180 && quality < QUALITY.length - 1) { quality++; slow = 0; relayout(); }
}

platform.hapticsOn = options.haptics;

const ui = new UI({
  options, records, onAction: action,
  onOption(key) {
    saveOptions(options); platform.hapticsOn = options.haptics; audio.wake(); audio.mix();
    if (key === 'lefty') relayout();
    if (key === 'haptics') platform.haptic('medium');
    if (key === 'volume' || key === 'shake' || key === 'assist' || key === 'lefty') audio.play('ui');
  },
  portrait: (c, type) => renderer.portrait(c, type),
  version: platform.version,
});
const hitEl = document.querySelector('#hit');

const input = new Input(document.querySelector('#controls'), canvas, {
  gesture: () => audio.wake(),
  cycle: (i, step) => { run.cycle(i, step); platform.haptic('tick'); },
  select: (i, n) => run.select(i, n),
  pause: () => action('pause'),
  back: () => goBack(),
  nav: dir => { ui.nav(dir); },
  padNav: () => document.body.classList.add('nav-ring'),
  accept: () => ui.accept(),
  start: () => { if (state === 'paused') action('resume'); else ui.accept(); },
  quick: n => { if (state === 'title') action(['solo', 'coop', 'deathmatch'][n]); else if (state === 'room') action('room' + n); },
  scheme: (i, s) => { relayout(); if (i === 0 && state === 'room') ui.roomHint(s); },
  lost: () => { if (state === 'playing') pause(); },
});
ui.panel.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') input.setScheme(0, 'touch'); }, true);

/* ---------- screens ---------- */
function setState(next, data) {
  state = next; acc = 0;
  if (next !== 'playing') { hold = 0; ui.count(''); }
  input.playing = next === 'playing';
  input.clear();
  ui.show(next, data);
  platform.keepScreenOn(next === 'playing');
  if (next !== 'playing') ui.flag('danger', document.querySelector('#danger'), 'on', false);
  relayout();
}
const inRun = () => RUN_SCREENS.includes(state) || (state === 'settings' && settingsFrom === 'paused');

function action(name) {
  audio.wake();
  if (name !== 'pause') { audio.play('ui'); platform.haptic('tick'); }
  if (['solo', 'coop', 'deathmatch'].includes(name)) { mode = name; showRoom(); }
  else if (name.startsWith('room')) start(Number(name.slice(4)));
  else if (name === 'title') { saveRecords(records); setState('title'); }
  else if (name === 'help') setState('help');
  else if (name === 'settings') { settingsFrom = state; setState('settings', { inRun: state === 'paused' }); }
  else if (name === 'settingsdone') { if (settingsFrom === 'paused') showPaused(); else setState('title'); }
  else if (name === 'pause') pause();
  else if (name === 'resume') resume();
  else if (name === 'restart') start(roomIndex);
}
function showRoom() { input.players = mode === 'solo' ? 1 : 2; setState('room', { mode, scheme: input.scheme[0] }); }
function start(index) {
  roomIndex = index; before = { best: records.best, wave: records.wave };
  input.players = mode === 'solo' ? 1 : 2; input.pointer.aim = false; audio.next = 0; coast = 0;
  run.start(mode, index);
  renderer.clearFx();
  ui.resetHud(mode);
  setState('playing');
  renderer.warm();
  drain(); ui.paintHud(run);
  last = performance.now();
}
function pause() { if (state === 'playing') { saveRecords(records); showPaused(); } else if (state === 'paused') resume(); }
function showPaused() { setState('paused', { mode, wave: run.wave, score: run.score, room: ROOMS[roomIndex].name, kills: run.players.map(p => p.kills) }); }
function resume() { setState('playing'); hold = HOLD; holdShown = 0; last = performance.now(); }
function finish() {
  records.runs++; records.kills += run.kills;
  records.best = Math.max(records.best, run.score); records.wave = Math.max(records.wave, run.wave);
  saveRecords(records);
  ui.paintHud(run);
  coast = 1.2;
  const survival = mode !== 'deathmatch';
  setState('over', { mode, winner: run.winner, score: run.score, wave: run.wave, kills: run.kills, peak: run.peak, players: run.players, newBest: survival && run.score > before.best, newWave: survival && run.wave > before.wave });
}
/** Back button, Esc or controller B. Returns false when there is nowhere left to go. */
function goBack() {
  if (state === 'title') return false;
  if (state === 'playing') pause();
  else action({ paused: 'resume', settings: 'settingsdone' }[state] || 'title');
  return true;
}

/* ---------- simulation events ---------- */
function drain() {
  let over = false;
  for (const e of run.events) switch (e.t) {
    case 'sfx': audio.play(e.a, e.b); break;
    case 'toast': ui.toast(e.a, e.b, /UNLOCKED|CLEAR$/.test(e.a) ? 'gold' : e.b <= 1.2 ? 'small' : ''); break;
    case 'hurt': platform.haptic('medium'); if (options.haptics) input.rumble(e.a, .5, .8, 120); hitEl.classList.remove('on'); void hitEl.offsetWidth; hitEl.classList.add('on'); break;
    case 'kill': renderer.pop(e.a); break;
    case 'spark': renderer.spark(e.a, e.b); break;
    case 'down': platform.haptic('death'); if (options.haptics) input.rumble(e.a, 1, 1, 380); break;
    case 'explode': platform.haptic('heavy'); if (options.haptics) for (let i = 0; i < input.players; i++) input.rumble(i, .9, .3, 180); break;
    case 'unlock': platform.haptic('unlock'); break;
    case 'pickup': platform.haptic('tick'); break;
    case 'wave': records.wave = Math.max(records.wave, e.a); saveRecords(records); break;
    case 'over': over = true; break;
  }
  run.events.length = 0;
  if (run.score > records.best) records.best = run.score;
  if (over) finish();
}

/* ---------- loop ---------- */
function relayout() {
  const players = inRun() || state === 'room' ? input.players : 1;
  place = ui.layout({ players, touch: input.scheme.map(s => s === 'touch'), lefty: options.lefty });
  input.lefty = options.lefty; input.stickRadius = place.stickRadius;
  input.sticks.forEach((s, i) => { s.move.home = place.homes[i].move; s.aim.home = place.homes[i].aim; });
  renderer.lights = QUALITY[quality].lights;
  renderer.resize(place.scale * QUALITY[quality].res);
  if (shellPaused) shellDraw = true;
}
const view = { shake: true, playing: true, guide: [false, false], pointer: null, dt: 0 };

/** Three beats before the run thaws, so thumbs can find the sticks again. */
function countdown(elapsed) {
  hold -= elapsed;
  const n = Math.ceil(hold / (HOLD / 3));
  if (hold <= 0) { hold = 0; ui.count(''); audio.play('go'); last = performance.now(); return; }
  if (n !== holdShown) { holdShown = n; ui.count(String(n)); audio.play('count'); platform.haptic('tick'); }
}

function frame(now) {
  requestAnimationFrame(frame);
  frames++;
  const elapsed = Math.min(.1, Math.max(0, (now - last) / 1000));
  last = now;
  input.poll(now);
  if (state === 'playing' && hold > 0) { countdown(elapsed); input.paint(); }
  else if (state === 'playing') {
    govern(elapsed);
    acc += elapsed;
    for (let n = 0; acc >= STEP && n < 6 && state === 'playing'; n++) {
      for (const p of run.players) {
        const out = input.read(p.id, inputs[p.id], p);
        if (options.assist && !out.fire && !out.auto && input.scheme[p.id] === 'touch') { const t = run.threat(p); out.auto = !!t && Math.hypot(t.x - p.x, t.y - p.y) < 260; }
      }
      run.update(STEP, inputs); acc -= STEP;
      if (run.events.length) drain();
    }
    if (acc > STEP) acc = 0; // too far behind: drop time instead of spiralling
    input.paint();
    if (now >= hudAt && state === 'playing') {
      hudAt = now + 100;
      if (ui.paintHud(run) && now >= pulseAt) { pulseAt = now + 1100; audio.play('pulse'); }
    }
  } else if (state === 'over' && coast > 0) { coast -= elapsed; run.coast(elapsed); }
  else if (!inRun()) stepDemo(elapsed);

  const heat = mode === 'deathmatch' ? 2 : run.mult >= 22 ? 3 : run.mult >= 8 ? 2 : run.mult >= 4 ? 1 : 0;
  audio.tick(state === 'playing' && !hold ? 'combat' : inRun() && state !== 'over' ? null : 'calm', mode === 'deathmatch' && inRun(), heat);

  const live = inRun();
  view.playing = state === 'playing' || !live;
  view.dt = state === 'playing' && !hold || (state === 'over' && coast > 0) || !live ? elapsed : 0;
  view.shake = live && options.shake && state === 'playing';
  view.guide[0] = input.scheme[0] !== 'keys'; view.guide[1] = true;
  view.pointer = live && input.scheme[0] === 'keys' && input.pointer.aim ? input.pointer : null;
  if (!shellPaused || state !== 'paused' || shellDraw) {
    renderer.draw(live ? run : demo, live ? (state === 'playing' ? acc / STEP : 1) : Math.min(1, demoAcc / STEP), view);
    shellDraw = false;
  }
}

/* The title screen plays itself: a bot holds the line behind the menus. */
let demoAcc = 0, demoRoom = 0;
demo.start('solo', demoRoom);
for (let i = 0; i < 60 * 14 && !demo.over; i++) { demo.update(STEP, [botInput(demo, 0, demoInputs[0])]); demo.events.length = 0; }
function stepDemo(elapsed) {
  if (reduced.matches) return;
  demoAcc += elapsed;
  for (let n = 0; demoAcc >= STEP && n < 4; n++) {
    botInput(demo, 0, demoInputs[0]); demo.update(STEP, demoInputs); demo.events.length = 0; demoAcc -= STEP;
    if (demo.over) { demoRoom = (demoRoom + 1) % ROOMS.length; demo.start('solo', demoRoom); }
  }
  if (demoAcc > STEP) demoAcc = 0;
}

/* ---------- lifecycle and native hooks ---------- */
function background() { input.clear(); if (state === 'playing') pause(); saveRecords(records); audio.suspend(); }
function foreground() { last = performance.now(); if (audio.ctx) audio.wake(); }
addEventListener('resize', relayout);
// The floor is baked with canvas text: repaint it once the bundled fonts have arrived.
document.fonts?.ready.then(() => renderer.refresh());
addEventListener('blur', () => { input.clear(); if (state === 'playing') pause(); });
document.addEventListener('visibilitychange', () => (document.hidden ? background() : foreground()));
for (const t of ['pointerdown', 'pointerup', 'click']) addEventListener(t, () => audio.wake(), { capture: true, passive: true });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('selectstart', e => e.preventDefault());

window.__bastionBack = goBack;
window.__bastionLifecycle = phase => {
  shellPaused = phase === 'pause'; shellDraw = true;
  if (shellPaused) background(); else foreground();
};
/** Safe-area insets in CSS px, for WebViews that don't report env(safe-area-inset-*). */
window.__bastionInsets = (l, t, r, b) => { Object.assign(ui.native, { l, t, r, b }); relayout(); };

/* Read-only snapshot for verification. */
Object.defineProperty(window, '__bastion', { get: () => Object.freeze({
  state, mode, room: ROOMS[roomIndex].name, wave: run.wave, score: run.score, mult: run.mult, unlocked: run.unlocked, kills: run.kills,
  time: run.time, dmTime: run.dmTime, queue: run.queue.length, maxEnemies: run.maxEnemies, frames,
  players: run.players.map(p => ({ id: p.id, x: p.x, y: p.y, hp: p.hp, ammo: p.ammo, weapon: p.weapon, kills: p.kills, face: p.face })),
  enemies: run.enemies.map(e => ({ id: e.id, x: e.x, y: e.y, hp: e.hp, type: e.type })),
  barrels: run.barrels.filter(b => !b.dead).map(b => ({ x: b.x, y: b.y, fuse: b.fuse })), crates: run.crates.map(c => ({ ...c })), bullets: run.bullets.length,
  scheme: [...input.scheme], layout: { kind: place.kind, scale: place.scale, arena: { ...place.arena } }, quality,
  audio: { state: audio.ctx?.state || 'not-started', cues: { ...audio.cues } }, options: { ...options }, records: { ...records },
}) });

/* State-changing hook for automated tests only: absent unless the page is opened with ?test=1. */
if (new URLSearchParams(location.search).get('test') === '1') window.__bastionTest = {
  heal: () => run.players.forEach(p => { p.hp = 100; p.ammo = 160; }),
  wave: n => { run.wave = n - 1; run.enemies.length = 0; run.nextWave(); },
  streak: n => { run.mult = run.peak = n; run.multTime = 3.5; },
  clock: t => { run.dmTime = t; },
  hurt: (i, amount) => { run.players[i].invuln = 0; run.hurt(run.players[i], amount); },
  crowd: n => { while (run.enemies.length < n) run.spawn(['husk', 'husk', 'runner', 'ember', 'brute'][run.enemies.length % 5]); },
};

setState('title');
document.body.classList.add('ready');
requestAnimationFrame(frame);

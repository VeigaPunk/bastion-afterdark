/* Differential test: runs the owner's original browser game under a stub DOM next to the port,
   feeds both the same scripted keys, and compares their state every step.
   Needs the original source: ORIG_GAME=/path/to/game.js (default /tmp/orig/game.js); skipped when absent. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Sim, makeInput } from '../app/src/main/assets/game/js/sim.js';
import { botInput } from '../app/src/main/assets/game/js/bot.js';

const ORIG = process.env.ORIG_GAME || '/tmp/orig/game.js';

function bootOriginal() {
  const listeners = {}, store = new Map();
  let raf = null;
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : any()), set: () => true, apply: () => any() });
  const el = () => ({ style: {}, dataset: {}, addEventListener() {}, setAttribute() {}, focus() {}, getContext: () => any(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 400 }), querySelector: () => el() });
  const cache = {}, canvasOn = {};
  cache['#game'] = { ...el(), addEventListener: (t, f) => { canvasOn[t] = f; }, setPointerCapture() {} };
  const win = {
    document: { querySelector: s => (cache[s] ||= el()), querySelectorAll: () => [], createElement: el, addEventListener() {}, hidden: false },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    matchMedia: () => ({ matches: false }), addEventListener: (t, f) => (listeners[t] ||= []).push(f),
    requestAnimationFrame: f => { raf = f; }, performance: { now: () => 0 },
    HTMLButtonElement: class {}, HTMLInputElement: class {}, console, Math, JSON, Object, Number, Array, Set, Map, String, Infinity,
  };
  win.window = win;
  vm.runInContext(readFileSync(ORIG, 'utf8'), vm.createContext(win));
  let clock = 0;
  return {
    key: (code, down) => listeners[down ? 'keydown' : 'keyup'].forEach(f => f({ code, repeat: false, target: {}, preventDefault() {} })),
    mouse: (type, x, y) => canvasOn[type]({ pointerType: 'mouse', clientX: x, clientY: y, pointerId: 1 }),
    frame: () => { clock += 1000 / 60; raf(clock); },
    get s() { return win.__bastion; },
  };
}

const KEYS = [{ KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] }, { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }];
const FIRE = ['Space', 'Numpad0'], CYCLE = ['KeyQ', 'NumpadDecimal'];

/* `skilled` runs let the bot steer P1 (keys to move, mouse to aim) so late weapons, drums, embers and brutes are covered. */
const CASES = [
  ['solo', 0, 60, false], ['coop', 1, 75, false], ['deathmatch', 0, 60, false], ['deathmatch', 2, 60, false],
  ['solo', 0, 300, true], ['solo', 1, 300, true], ['solo', 2, 300, true], ['coop', 0, 300, true], ['deathmatch', 1, 200, true],
];
for (const [mode, room, seconds, skilled] of CASES) {
  test(`${mode} in room ${room}, ${skilled ? 'skilled' : 'random'} input: port matches the original for up to ${seconds}s`, { skip: !existsSync(ORIG) && 'original source not available' }, () => {
    const orig = bootOriginal();
    for (const digit of [{ solo: 1, coop: 2, deathmatch: 3 }[mode], room + 1]) { orig.key('Digit' + digit, true); orig.key('Digit' + digit, false); }
    const sim = new Sim();
    sim.start(mode, room);
    const inputs = [makeInput(), makeInput()], bot = makeInput(), held = new Set(), mouse = { x: 0, y: 0, on: false };
    let rng = 99 + room, steps = 0;
    const rand = () => (rng = (rng * 48271) % 2147483647) / 2147483647;
    const press = (code, want) => { if (want !== held.has(code)) { orig.key(code, want); want ? held.add(code) : held.delete(code); } };
    for (let frame = 0; frame < seconds * 60; frame++) {
      for (let p = 0; p < sim.players.length; p++) {
        if (skilled && p === 0) {
          botInput(sim, 0, bot);
          for (const code in KEYS[0]) press(code, bot.mx * KEYS[0][code][0] + bot.my * KEYS[0][code][1] > .38);
          const t = sim.threat(sim.players[0]);
          if (t) { orig.mouse('pointermove', mouse.x = t.x, mouse.y = t.y); mouse.on = true; }
          press('Space', bot.auto);
          if (frame % 400 === 399) { orig.key('KeyQ', true); orig.key('KeyQ', false); sim.cycle(0); }
        } else if (frame % 14 === 0) {
          for (const code of [...Object.keys(KEYS[p]), FIRE[p]]) press(code, rand() < (code === FIRE[p] ? .85 : .35));
          if (rand() < .05) { orig.key(CYCLE[p], true); orig.key(CYCLE[p], false); sim.cycle(p); }
        }
      }
      orig.frame();
      const o = orig.s;
      while (!sim.over && sim.time < o.time - 1e-9) {
        for (let p = 0; p < sim.players.length; p++) {
          const i = inputs[p]; i.mx = i.my = 0; i.fire = held.has(FIRE[p]);
          for (const code in KEYS[p]) if (held.has(code)) { i.mx += KEYS[p][code][0]; i.my += KEYS[p][code][1]; }
          i.aim = p === 0 && mouse.on;
          if (i.aim) {
            // Same formula as the game: aim from the position after this step's movement.
            const at = { x: sim.players[p].x, y: sim.players[p].y }, len = Math.max(1, Math.hypot(i.mx, i.my));
            sim.move(at, i.mx / len * 125 / 60, i.my / len * 125 / 60);
            i.angle = Math.atan2(mouse.y - at.y, mouse.x - at.x);
          }
        }
        sim.update(1 / 60, inputs); steps++;
      }
      sim.events.length = 0;
      const where = `frame ${frame}, t=${o.time.toFixed(2)}`;
      assert.deepEqual([sim.wave, sim.score, sim.mult, sim.unlocked, sim.kills, sim.queue.length, sim.enemies.length, sim.bullets.length, sim.crates.length, sim.barrels.length],
        [o.wave, o.score, o.mult, o.unlocked, o.kills, o.queue, o.enemies.length, o.bullets, o.crates.length, o.barrels.length], where);
      const same = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${where}: ${what} ${a} vs ${b}`);
      sim.players.forEach((p, i) => { for (const k of ['x', 'y', 'hp', 'ammo', 'weapon', 'kills']) same(p[k], o.players[i][k], `P${i + 1}.${k}`); });
      sim.enemies.forEach((e, i) => { for (const k of ['id', 'x', 'y', 'hp']) same(e[k], o.enemies[i][k], `enemy ${e.id}.${k}`); });
      assert.equal(sim.over, o.state === 'over', where);
      if (sim.over) break;
    }
    assert.ok(steps > 300, 'ran long enough to mean something');
    console.log(`    ${mode}/${room}: ${steps} steps compared, wave ${sim.wave}, kills ${sim.kills}, score ${sim.score}, tier ${sim.unlocked}, over ${sim.over}, dm ${sim.players.map(p => p.kills).join('-')}`);
  });
}

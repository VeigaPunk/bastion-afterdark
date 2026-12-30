/* Headless Input tests with stubbed DOM and gamepads: node --test tests/input.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../app/src/main/assets/game/js/input.js';

const pad = index => ({ id: 'fake', index, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });

function makeInput(t, { raw = [], players = 1, playing = false } = {}) {
  const listeners = {}, lost = [], nav = [], schemeEvents = [], calls = { accept: 0, back: 0, quick: [] };
  const keys = ['navigator', 'matchMedia', 'addEventListener', 'document'];
  const saved = Object.fromEntries(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const stub = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  stub('navigator', { maxTouchPoints: 0, getGamepads: () => raw });
  stub('matchMedia', () => ({ matches: false }));
  stub('addEventListener', (type, fn) => { (listeners[type] ||= []).push(fn); });
  stub('document', { body: { classList: { add() {}, remove() {} } } });
  t.after(() => { for (const k of keys) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; } });
  const root = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 400 }) };
  const input = new Input(root, canvas, {
    gesture() {}, cycle() {}, select() {}, pause() {}, scheme: (i, s) => schemeEvents.push([i, s]), lost: () => lost.push(1),
    nav: d => nav.push(d), accept: () => calls.accept++, back: () => calls.back++, quick: n => calls.quick.push(n),
  });
  input.players = players; input.playing = playing;
  return { input, listeners, lost, nav, calls };
}

const key = (code, repeat = false) => ({ code, repeat, preventDefault() {} });

test('menuKey switches scheme to keys only for handled menu keys', t => {
  const { input, nav, calls } = makeInput(t);
  input.scheme[0] = 'pad';
  input.menuKey(key('ShiftLeft'));
  assert.equal(input.scheme[0], 'pad', 'unhandled key leaves scheme alone');
  input.menuKey(key('ArrowDown'));
  assert.equal(input.scheme[0], 'keys'); assert.deepEqual(nav, ['down']);
  input.scheme[0] = 'pad'; input.menuKey(key('Enter', true));
  assert.equal(input.scheme[0], 'pad', 'key repeat is ignored');
  input.menuKey(key('Enter'));
  assert.equal(input.scheme[0], 'keys'); assert.equal(calls.accept, 1);
  input.scheme[0] = 'pad'; input.menuKey(key('Escape'));
  assert.equal(input.scheme[0], 'keys'); assert.equal(calls.back, 1);
  input.scheme[0] = 'pad'; input.menuKey(key('Digit2'));
  assert.equal(input.scheme[0], 'keys'); assert.deepEqual(calls.quick, [1]);
});

test('Tab shows the nav ring without trapping focus or switching scheme', t => {
  const { input, nav, calls } = makeInput(t);
  const added = [];
  document.body.classList.add = c => added.push(c);
  let prevented = false;
  input.scheme[0] = 'pad';
  input.menuKey({ code: 'Tab', repeat: false, preventDefault() { prevented = true; } });
  assert.deepEqual(added, ['nav-ring']);
  assert.equal(prevented, false);
  assert.equal(input.scheme[0], 'pad');
  assert.deepEqual(nav, []); assert.equal(calls.accept, 0);
});

test('pad slots stay stable and a lone index-1 pad still belongs to P1', t => {
  const one = pad(1), zero = pad(0), raw = [null, one];
  const { input } = makeInput(t, { raw, players: 2 });
  input.poll(0);
  assert.equal(input.pads[0], one); assert.equal(input.pads[1], null);
  raw[0] = zero; // pad 0 arrives later: fills the free slot instead of displacing pad 1
  input.poll(16);
  assert.equal(input.pads[0], one); assert.equal(input.pads[1], zero);

  raw[1] = null; input.poll(32); // pad 1 in slot 0 leaves; pad 0 in slot 1 does not move
  assert.equal(input.pads[0], null); assert.equal(input.pads[1], zero);

  const bothRaw = [zero, one];
  const two = makeInput(t, { raw: bothRaw, players: 2 });
  two.input.poll(0);
  assert.equal(two.input.pads[0], zero); assert.equal(two.input.pads[1], one);
  two.input.setScheme(0, 'pad'); two.input.setScheme(1, 'pad');
  bothRaw[0] = null; // browser hole at index 0
  two.input.poll(16);
  assert.equal(two.input.pads[0], null); assert.equal(two.input.pads[1], one);
  assert.equal(two.input.scheme[1], 'pad', 'P2 keeps their controller');
  const x = { mx: 0 }, p2 = { id: 1, face: 0 };
  one.axes[0] = 1; two.input.poll(32); two.input.read(1, x, p2);
  assert.ok(x.mx > .5, 'remaining controller in slot 1 steers P2');
});

test('disconnect pauses only when an active pad user loses their controller', t => {
  const padA = pad(0), padC = pad(2), raw = [padA, null, padC];
  const g = makeInput(t, { raw, players: 2, playing: true });
  g.input.poll(0);
  g.input.setScheme(0, 'pad'); g.input.setScheme(1, 'touch');
  // Unrelated controller at index 2 unplugs: no pause.
  raw[2] = null; g.listeners.gamepaddisconnected[0]({});
  assert.equal(g.lost.length, 0); assert.equal(g.input.scheme[0], 'pad');
  // P1's controller unplugs: pause once.
  raw[0] = null; g.listeners.gamepaddisconnected[0](new Event('gamepaddisconnected'));
  assert.equal(g.lost.length, 1); assert.equal(g.input.scheme[0], g.input.home);
  // A repeat disconnect with no active pad lost does not pause again.
  g.input.playing = true;
  g.listeners.gamepaddisconnected[0]({});
  assert.equal(g.lost.length, 1);
});

test('unplugging P1 pad does not let a spare third controller slip into its slot unpause', t => {
  const a = pad(0), b = pad(1), spare = pad(2), raw = [a, b, spare];
  const g = makeInput(t, { raw, players: 2, playing: true });
  g.input.poll(0);
  g.input.setScheme(0, 'pad'); g.input.setScheme(1, 'pad');
  raw[0] = null; g.listeners.gamepaddisconnected[0]({});
  assert.equal(g.lost.length, 1, 'P1 losing their controller still pauses when a spare pad is connected');
  assert.equal(g.input.scheme[0], g.input.home, 'P1 does not silently inherit the spare pad');
  assert.equal(g.input.pads[1], b, 'P2 keeps their controller');
});

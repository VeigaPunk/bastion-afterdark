/* Touch sticks, gamepads, keyboard and mouse, merged into one intent per player.
   Each player has a `scheme` ('touch' | 'pad' | 'keys'): the last device they used. */
import { W, H } from './data.js';

export const BINDS = [
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', fire: 'Space', cycle: 'KeyQ' },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', fire: 'Numpad0', cycle: 'NumpadDecimal' },
];
const AIM_KEYS = { left: ['KeyJ', 'Numpad4'], right: ['KeyL', 'Numpad6'], up: ['KeyI', 'Numpad8'], down: ['KeyK', 'Numpad5'] };
const GAME_KEYS = new Set(['Space', 'Tab', ...BINDS.flatMap(b => Object.values(b)), ...Object.values(AIM_KEYS).flat()]);
const MOVE_DEAD = .14, AIM_DEAD = .3, PAD_DEAD = .22, PAD_AIM_DEAD = .35;
const PAD = { A: 0, B: 1, X: 2, Y: 3, L1: 4, R1: 5, L2: 6, R2: 7, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

export class Input {
  /** `on` holds the callbacks: gesture, cycle, select, pause, nav, accept, back, scheme, lost. */
  constructor(root, canvas, on) {
    this.root = root; this.canvas = canvas; this.on = on;
    this.playing = false; this.players = 1; this.lefty = false;
    this.keys = new Set();
    this.touches = new Map(); // pointerId -> role
    this.sticks = [0, 1].map(i => ({ move: this.makeStick(i, 'move'), aim: this.makeStick(i, 'aim'), fire: false }));
    this.pointer = { x: W / 2, y: H / 2, down: false, aim: false };
    const touchFirst = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    this.home = touchFirst ? 'touch' : 'keys';
    this.scheme = [this.home, this.home];
    this.pads = [null, null]; this.padHeld = [new Set(), new Set()]; this.navAt = 0; this.navDir = '';
    this.bind();
  }

  makeStick(player, kind) {
    const el = this.root.querySelector(`.stick[data-player="${player}"][data-kind="${kind}"]`);
    return { el, knob: el?.querySelector('span'), id: null, x: 0, y: 0, ox: 0, oy: 0, dirty: false };
  }

  bind() {
    const { root } = this;
    root.addEventListener('pointerdown', e => this.down(e));
    root.addEventListener('pointermove', e => this.moveTo(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(t, e => this.up(e));
    root.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('keydown', e => this.key(e, true));
    addEventListener('keyup', e => this.key(e, false));
    addEventListener('gamepaddisconnected', () => {
      const had = this.pads.map((p, i) => p && i < this.players && this.scheme[i] === 'pad' ? p.index : -1);
      this.poll(0);
      let lost = false;
      for (let i = 0; i < 2; i++) {
        if (had[i] < 0 || this.pads[i]?.index === had[i]) continue;
        if (this.scheme[i] === 'pad') this.setScheme(i, this.home);
        lost = true;
      }
      if (lost) this.on.lost();
    });
  }

  setScheme(i, scheme) {
    if (this.scheme[i] === scheme) return;
    this.scheme[i] = scheme;
    if (scheme !== 'touch') this.release(i);
    this.on.scheme(i, scheme);
  }

  /* ---------- touch ---------- */
  down(e) {
    if (!this.playing) return;
    e.preventDefault(); this.on.gesture();
    if (e.pointerType === 'mouse') {
      if (e.button) return;
      this.setScheme(0, 'keys'); this.toWorld(e); this.pointer.down = this.pointer.aim = true;
      this.capture(e.pointerId);
      return;
    }
    const half = e.clientX < innerWidth / 2 ? 0 : 1, two = this.players === 2;
    const control = e.target.closest?.('[data-ctl]');
    const player = control ? Number(control.dataset.player) : two ? half : 0;
    this.setScheme(player, 'touch');
    if (control?.dataset.ctl === 'weapon') { this.on.cycle(player, 1); return; }
    this.capture(e.pointerId);
    if (control?.dataset.ctl === 'fire') {
      this.touches.set(e.pointerId, { kind: 'fire', player, el: control });
      this.sticks[player].fire = true; control.classList.add('on');
      return;
    }
    const kind = two || half === (this.lefty ? 1 : 0) ? 'move' : 'aim', stick = this.sticks[player][kind];
    if (stick.id !== null) return; // that thumb is already down
    stick.id = e.pointerId; stick.x = stick.y = 0;
    this.touches.set(e.pointerId, { kind, player, stick });
    const r = this.radius();
    // Float to the thumb, but keep the whole ring on screen.
    stick.ox = Math.max(r * .75, Math.min(innerWidth - r * .75, e.clientX));
    stick.oy = Math.max(r * .75, Math.min(innerHeight - r * .75, e.clientY));
    stick.el.classList.add('on'); stick.dirty = true;
    if (kind === 'aim') document.body.classList.add('aiming');
    this.drag(stick, e.clientX, e.clientY);
  }
  moveTo(e) {
    if (!this.playing) return;
    if (e.pointerType === 'mouse') { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 0) { this.toWorld(e); this.pointer.aim = true; this.setScheme(0, 'keys'); } return; }
    const role = this.touches.get(e.pointerId);
    if (role?.stick) this.drag(role.stick, e.clientX, e.clientY);
  }
  up(e) {
    if (e.pointerType === 'mouse') { this.pointer.down = false; return; }
    const role = this.touches.get(e.pointerId);
    if (role) { this.touches.delete(e.pointerId); this.drop(role); }
  }
  drop(role) {
    if (role.kind === 'fire') { this.sticks[role.player].fire = [...this.touches.values()].some(r => r.kind === 'fire' && r.player === role.player); if (!this.sticks[role.player].fire) role.el.classList.remove('on'); }
    else { const s = role.stick; s.id = null; s.x = s.y = 0; s.dirty = true; s.el.classList.remove('on'); if (role.kind === 'aim') document.body.classList.remove('aiming'); }
  }
  drag(stick, x, y) {
    const r = this.radius();
    let dx = x - stick.ox, dy = y - stick.oy;
    const d = Math.hypot(dx, dy);
    // The base trails a thumb that overshoots, so reversing direction is always immediate.
    if (d > r * 1.25) { const k = (d - r * 1.25) / d; stick.ox += dx * k; stick.oy += dy * k; dx = x - stick.ox; dy = y - stick.oy; }
    const n = Math.max(r, Math.hypot(dx, dy));
    stick.x = dx / n; stick.y = dy / n; stick.dirty = true;
  }
  radius() { return this.stickRadius || 46; }
  capture(id) { try { this.root.setPointerCapture(id); } catch { /* pointer already gone */ } }
  toWorld(e) { const r = this.canvas.getBoundingClientRect(); this.pointer.x = (e.clientX - r.left) / r.width * W; this.pointer.y = (e.clientY - r.top) / r.height * H; }

  release(player) { for (const [id, role] of [...this.touches]) if (role.player === player) { this.touches.delete(id); this.drop(role); } }
  /** Drop every held control: on pause, blur and screen changes. Held pad buttons must be re-pressed. */
  clear() {
    this.keys.clear(); this.pointer.down = false;
    this.release(0); this.release(1);
    this.root.querySelectorAll('.on').forEach(n => n.classList.remove('on'));
    document.body.classList.remove('aiming');
    this.latch = true;
  }
  /** Move the stick graphics, at most once per frame. */
  paint() {
    for (const s of this.sticks) for (const kind of ['move', 'aim']) {
      const k = s[kind];
      if (!k.el || !k.dirty) continue;
      k.dirty = false;
      const r = this.radius();
      if (k.id === null) { k.el.style.transform = k.knob.style.transform = ''; continue; }
      const box = k.home || { x: 0, y: 0 };
      k.el.style.transform = `translate3d(${k.ox - box.x}px,${k.oy - box.y}px,0)`;
      k.knob.style.transform = `translate3d(${k.x * r * .62}px,${k.y * r * .62}px,0)`;
    }
  }

  /* ---------- keyboard ---------- */
  key(e, down) {
    if (down) this.on.gesture();
    if (!down) { this.keys.delete(e.code); return; }
    if (!this.playing) { this.menuKey(e); return; }
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); this.on.pause(); return; }
    this.keys.add(e.code);
    const solo = this.players === 1, arrow = e.code.startsWith('Arrow');
    const owner = Object.values(BINDS[0]).includes(e.code) || (solo && arrow) ? 0 : GAME_KEYS.has(e.code) && !solo ? 1 : -1;
    if (owner >= 0) this.setScheme(owner, 'keys');
    BINDS.forEach((b, i) => { if (i < this.players && e.code === b.cycle) this.on.cycle(i, 1); });
    if (/^Digit[1-6]$/.test(e.code)) this.on.select(0, Number(e.code[5]) - 1);
  }
  menuKey(e) {
    if (e.code === 'Tab') { document.body.classList.add('nav-ring'); return; }
    const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.code];
    if (dir) { e.preventDefault(); this.setScheme(0, 'keys'); this.on.nav(dir); }
    else if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) { e.preventDefault(); this.setScheme(0, 'keys'); this.on.accept(); }
    else if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { e.preventDefault(); this.setScheme(0, 'keys'); this.on.back(); }
    else if (/^Digit[1-3]$/.test(e.code) && !e.repeat) { this.setScheme(0, 'keys'); this.on.quick(Number(e.code[5]) - 1); }
  }

  /* ---------- gamepads ---------- */
  poll(now) {
    const raw = navigator.getGamepads ? navigator.getGamepads() : [], live = [];
    for (const p of raw) if (p && p.connected) live.push(p);
    // Keep a controller in its slot so unplugging one never hands another player a new stick.
    for (let i = 0; i < 2; i++) {
      const id = this.pads[i]?.index;
      this.pads[i] = id === undefined ? null : live.find(p => p.index === id) || null;
    }
    for (const p of live) if (!this.pads.some(q => q && q.index === p.index)) {
      const free = this.pads.indexOf(null);
      if (free >= 0) this.pads[free] = p;
    }
    for (let i = 0; i < 2; i++) {
      const pad = this.pads[i], held = this.padHeld[i];
      if (!pad) { held.clear(); if (this.scheme[i] === 'pad') this.setScheme(i, this.home); continue; }
      const pressed = b => { const n = pad.buttons[b]; return !!n && (n.pressed || n.value > .35); };
      let used = Math.hypot(pad.axes[0] || 0, pad.axes[1] || 0) > .4 || Math.hypot(pad.axes[2] || 0, pad.axes[3] || 0) > .4;
      for (let b = 0; b < pad.buttons.length; b++) {
        const on = pressed(b), was = held.has(b);
        if (on) used = true;
        if (on && !was) { held.add(b); this.button(i, b); } else if (!on && was) held.delete(b);
        if (!on && this.latched) this.latched[i].delete(b);
      }
      if (this.latch) { this.latched ||= [new Set(), new Set()]; this.latched[i] = new Set(held); }
      if (used && i < this.players) { if (!this.playing) this.on.padNav?.(); this.setScheme(i, 'pad'); }
      if (!this.playing) this.navStick(pad, now);
    }
    this.latch = false;
  }
  button(i, b) {
    this.on.gesture();
    if (this.playing) {
      if (i >= this.players) return;
      if (b === PAD.START) this.on.pause();
      else if (b === PAD.L1 || b === PAD.X) this.on.cycle(i, -1);
      else if (b === PAD.R1 || b === PAD.Y) this.on.cycle(i, 1);
      return;
    }
    if (b === PAD.A) this.on.accept();
    else if (b === PAD.B) this.on.back();
    else if (b === PAD.START) this.on.start();
    else if (b === PAD.UP) this.on.nav('up'); else if (b === PAD.DOWN) this.on.nav('down');
    else if (b === PAD.LEFT) this.on.nav('left'); else if (b === PAD.RIGHT) this.on.nav('right');
  }
  navStick(pad, now) {
    const x = pad.axes[0] || 0, y = pad.axes[1] || 0;
    const dir = Math.max(Math.abs(x), Math.abs(y)) < .55 ? '' : Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
    if (!dir) { if (pad === this.pads[0]) this.navDir = ''; return; }
    if (dir === this.navDir && now < this.navAt) return;
    this.navAt = now + (dir === this.navDir ? 160 : 380); this.navDir = dir;
    this.on.nav(dir);
  }
  rumble(i, strong, weak, ms) {
    try { this.pads[i]?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {}); } catch { /* not supported */ }
  }

  /* ---------- merge ---------- */
  /** Fill `out` with player `i`'s intent for this step. */
  read(i, out, player) {
    const b = BINDS[i], keys = this.keys, has = k => (keys.has(k) ? 1 : 0);
    out.mx = has(b.right) - has(b.left); out.my = has(b.down) - has(b.up);
    out.fire = keys.has(b.fire); out.aim = out.auto = false; out.angle = player.face;
    if (this.players === 1) { out.mx += has('ArrowRight') - has('ArrowLeft'); out.my += has('ArrowDown') - has('ArrowUp'); }
    if (i === 0 && this.scheme[0] === 'keys' && this.pointer.aim) {
      out.aim = true; out.fire ||= this.pointer.down;
      out.angle = Math.atan2(this.pointer.y - player.y, this.pointer.x - player.x);
    }
    if (i === 1) {
      const any = l => (l.some(k => keys.has(k)) ? 1 : 0), fx = any(AIM_KEYS.right) - any(AIM_KEYS.left), fy = any(AIM_KEYS.down) - any(AIM_KEYS.up);
      if (fx || fy) { out.aim = out.fire = true; out.angle = Math.atan2(fy, fx); }
    }
    if (this.scheme[i] === 'touch') {
      const { move, aim, fire } = this.sticks[i], m = Math.hypot(move.x, move.y);
      if (m > MOVE_DEAD) { const k = Math.min(1, (m - MOVE_DEAD) / (.8 - MOVE_DEAD)) / m; out.mx = move.x * k; out.my = move.y * k; }
      if (Math.hypot(aim.x, aim.y) > AIM_DEAD) { out.aim = out.fire = true; out.angle = Math.atan2(aim.y, aim.x); }
      else if (fire) out.auto = true;
    } else if (this.scheme[i] === 'pad' && this.pads[i]) {
      const pad = this.pads[i], held = this.padHeld[i], latched = this.latched?.[i];
      const lx = pad.axes[0] || 0, ly = pad.axes[1] || 0, rx = pad.axes[2] || 0, ry = pad.axes[3] || 0, m = Math.hypot(lx, ly);
      const down = n => (held.has(n) && !latched?.has(n) ? 1 : 0);
      if (m > PAD_DEAD) { const k = Math.min(1, (m - PAD_DEAD) / (.95 - PAD_DEAD)) / m; out.mx = lx * k; out.my = ly * k; }
      else { const dx = down(PAD.RIGHT) - down(PAD.LEFT), dy = down(PAD.DOWN) - down(PAD.UP); if (dx || dy) { out.mx = dx; out.my = dy; } }
      if (down(PAD.R2) || down(PAD.A)) out.fire = true;
      if (Math.hypot(rx, ry) > PAD_AIM_DEAD) { out.aim = out.fire = true; out.angle = Math.atan2(ry, rx); }
    }
    return out;
  }
}

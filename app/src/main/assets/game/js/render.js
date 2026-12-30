/* Canvas renderer. The backing store matches device pixels; every rectangle edge is snapped to
   that grid, so the 640x400 pixel art stays sharp at fractional scales. Bodies are baked into
   per-type atlases (32 headings x 3 walk frames) at the current scale. */
import { W, H, ROOMS, WEAPONS } from './data.js';

const TAU = Math.PI * 2, TURNS = 32, FRAMES = 3, CELL = 42;
const MONO = '"JetBrains Mono",ui-monospace,"Roboto Mono","Droid Sans Mono",monospace';
const FX_MAX = 48;
const BRUTE = 1.4;

/** Body art in world units, facing +x. `leg` is -1, 0 or 1 (which foot leads). */
function paintBody(c, type, id, leg) {
  const R = (color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  if (type === 'player') {
    R('#0c140f', -4 + leg * 4, -7, 9, 5); R('#0c140f', -4 - leg * 4, 2, 9, 5);
    R('#101913', -8, -8, 14, 16);
    R(id ? '#b37441' : '#668957', -7, -7, 11, 14);
    R(id ? '#f4b778' : '#caed9c', -6, -7, 8, 3); R(id ? '#f4b778' : '#caed9c', -6, 4, 8, 3);
    R('#dbe5c5', -3, -5, 10, 10); R('#153327', 3, -4, 3, 8); R(id ? '#ffbd72' : '#96efd7', 4, -3, 2, 6);
    R('#181e19', 3, 5, 12, 4); R('#c5cbac', 12, 5, 5, 3); R('#17281c', -9, -5, 3, 10);
    return;
  }
  const ember = type === 'ember', runner = type === 'runner', brute = type === 'brute';
  R('#0e1711', -5 + leg * 3, -7, 9, 5); R('#0e1711', -5 - leg * 3, 2, 9, 5);
  R('#14211a', -7, -8, 14, 16);
  R(ember ? '#bc6c39' : brute ? '#65715b' : runner ? '#9b8e4d' : '#718b50', -6, -7, 11, 14);
  R(ember ? '#efae5c' : brute ? '#a4ac8c' : runner ? '#c6b768' : '#a0b674', -2, -5, 9, 10);
  R(ember ? '#fff7b2' : '#1a2718', 4, -4, 2, 3); R(ember ? '#fff7b2' : '#1a2718', 4, 2, 2, 3);
  const arm = ember ? '#d78745' : brute ? '#7c8870' : runner ? '#8a7d42' : '#627b45';
  R(arm, 1 - leg * 2, -10, 9, 3); R(arm, 1 + leg * 2, 7, 9, 3);
  if (brute) { R('#343f37', -4, -7, 5, 14); R('#8d9880', -3, -5, 1, 10); }
}

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.floor = canvasOf(1, 1);
    this.atlases = new Map();
    this.order = [];
    this.glows = new Map();
    this.lights = true; // additive glows; the quality governor turns them off on slow devices
    this.fx = [];
    this.scale = 0; this.room = -1;
  }

  /** Forget everything baked with the old fonts or art (fonts arrive after the first frame). */
  refresh() { this.room = -1; }

  /** `scale` = device pixels per world unit. */
  resize(scale) {
    if (Math.abs(scale - this.scale) < 1e-4) return;
    this.scale = scale;
    this.canvas.width = Math.round(W * scale); this.canvas.height = Math.round(H * scale);
    this.atlases.clear(); this.room = -1;
  }

  setRoom(index) {
    if (this.room === index) return;
    this.room = index;
    this.floor.width = this.canvas.width; this.floor.height = this.canvas.height;
    this.paintFloor(this.floor.getContext('2d', { alpha: false }), ROOMS[index], index);
  }

  rect(c, color, x, y, w, h) {
    const s = this.scale, x0 = Math.round(x * s), y0 = Math.round(y * s);
    c.fillStyle = color;
    c.fillRect(x0, y0, Math.max(1, Math.round((x + w) * s) - x0), Math.max(1, Math.round((y + h) * s) - y0));
  }
  frame(c, color, x, y, w, h, t = 1) {
    this.rect(c, color, x, y, w, t); this.rect(c, color, x, y + h - t, w, t);
    this.rect(c, color, x, y + t, t, h - t * 2); this.rect(c, color, x + w - t, y + t, t, h - t * 2);
  }
  text(c, str, x, y, size, color, align = 'left') {
    const s = this.scale;
    c.font = `bold ${Math.round(size * s)}px ${MONO}`; c.textAlign = align; c.fillStyle = color;
    c.fillText(str, Math.round(x * s), Math.round(y * s));
  }

  paintFloor(c, room, index) {
    const R = (...a) => this.rect(c, ...a);
    R('#0b1411', 0, 0, W, H); R(room.color, 10, 10, 620, 380);
    for (let x = 10; x < 630; x += 24) R('#50634422', x, 10, 1, 380);
    for (let y = 10; y < 390; y += 24) R('#50634422', 10, y, 620, 1);
    for (let i = 0; i < 65; i++) R(i % 3 ? '#0b110f24' : '#a5b59912', (i * 179 + 17) % 612 + 14, (i * 113 + 11) % 362 + 17, i % 7 + 1, 1);
    // Worn slabs and rivets, so large screens have some grain up close.
    for (let i = 0; i < 26; i++) { const x = 10 + 24 * ((i * 11 + 3) % 25), y = 10 + 24 * ((i * 7 + 2) % 15); R(i % 2 ? '#0b110f16' : '#c8d8b006', x + 1, y + 1, 23, 23); if (i % 3 === 0) for (const [dx, dy] of [[3, 3], [20, 3], [3, 20], [20, 20]]) R('#0b110f40', x + dx, y + dy, 1, 1); }
    this.frame(c, '#6e806440', 18, 18, 604, 364);
    for (const [x, y, w, h] of [[270, 10, 100, 8], [270, 382, 100, 8], [10, 155, 8, 90], [622, 155, 8, 90]]) {
      R('#111b16', x, y, w, h);
      for (let i = 0; i < (w > h ? w : h); i += 12) R('#a19c4c', x + (w > h ? i : 0), y + (h > w ? i : 0), w > h ? Math.min(6, w - i) : w, h > w ? Math.min(6, h - i) : h);
    }
    this.text(c, 'SECTOR 0' + (index + 1), 32, 365, 9, '#adc19232');
    this.text(c, 'NIGHTWATCH / KEEP CLEAR', 608, 365, 9, '#adc19232', 'right');
    for (const o of room.obstacles) {
      R('#08100b88', o.x + 5, o.y + 7, o.w, o.h); R('#142219', o.x, o.y, o.w, o.h); R('#526649', o.x, o.y, o.w, o.h - 5);
      R('#7a8a60', o.x, o.y, o.w, 3); R('#3d5137', o.x + 4, o.y + 6, o.w - 8, o.h - 15);
      this.frame(c, '#8b9a5d66', o.x + 7, o.y + 8, o.w - 14, o.h - 19);
      for (const dx of [5, o.w - 7]) R('#aec089', o.x + dx, o.y + 4, 2, 2);
    }
    // Night falls off toward the walls; the defenders carry their own light (see draw).
    const s = this.scale, g = c.createRadialGradient(W / 2 * s, H / 2 * s, H * .34 * s, W / 2 * s, H / 2 * s, W * .62 * s);
    g.addColorStop(0, '#05090700'); g.addColorStop(1, '#050907a6');
    c.fillStyle = g; c.fillRect(0, 0, W * s, H * s);
  }

  /* ---------- light ---------- */
  glowOf(color) {
    let g = this.glows.get(color);
    if (g) return g;
    g = canvasOf(64, 64);
    const c = g.getContext('2d'), grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, color); grad.addColorStop(.35, color + '8c'); grad.addColorStop(1, color + '00');
    c.fillStyle = grad; c.fillRect(0, 0, 64, 64);
    this.glows.set(color, g);
    return g;
  }
  /** Additive soft light; call between lightOn() and lightOff(). */
  glow(c, x, y, r, color, alpha) {
    if (alpha <= .01 || !this.lights) return;
    const s = this.scale;
    c.globalAlpha = Math.min(1, alpha);
    c.drawImage(this.glowOf(color), (x - r) * s, (y - r) * s, 2 * r * s, 2 * r * s);
  }
  lightOn(c) { c.globalCompositeOperation = 'lighter'; }
  lightOff(c) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }

  /* ---------- short-lived effects fed by simulation events ---------- */
  addFx(kind, x, y, size, life) {
    const list = this.fx;
    if (list.length >= FX_MAX) list.shift();
    list.push({ kind, x, y, size, life, span: life });
  }
  pop(e) { this.addFx(e.type === 'ember' ? 'popE' : 'pop', e.x, e.y, e.type === 'brute' ? 17 : 11, .2); }
  spark(x, y) { this.addFx('spark', x, y, 5, .12); }
  clearFx() { this.fx.length = 0; }

  atlas(type, id) {
    const key = type + id;
    let a = this.atlases.get(key);
    if (a) return a;
    const s = Math.min(this.scale, 3.2), cell = Math.ceil(CELL * s), size = type === 'brute' ? BRUTE : 1;
    a = canvasOf(cell * TURNS, cell * FRAMES); a.cell = cell;
    const c = a.getContext('2d');
    for (let f = 0; f < FRAMES; f++) for (let t = 0; t < TURNS; t++) {
      c.setTransform(s, 0, 0, s, cell * t + Math.round(cell / 2), cell * f + Math.round(cell / 2));
      c.fillStyle = '#03090770'; c.fillRect(-8 * size, -3 * size, 19 * size, 15 * size);
      c.rotate(t / TURNS * TAU); c.scale(size, size);
      paintBody(c, type, id, f - 1);
    }
    this.atlases.set(key, a);
    return a;
  }
  /** Bake every sprite up front so the first wave doesn't hitch. */
  warm() { for (const t of ['husk', 'runner', 'ember', 'brute']) this.atlas(t, 0); this.atlas('player', 0); this.atlas('player', 1); }

  body(c, x, y, face, type, id, step) {
    const a = this.atlas(type, id), s = this.scale, size = Math.round(CELL * s);
    const turn = ((Math.round((face || 0) / TAU * TURNS) % TURNS) + TURNS) % TURNS;
    const phase = Math.floor(step) & 3, f = phase === 0 ? 0 : phase === 2 ? 2 : 1;
    c.drawImage(a, a.cell * turn, a.cell * f, a.cell, a.cell, Math.round(x * s - size / 2), Math.round(y * s - size / 2), size, size);
  }

  /** Enlarged stand-alone portrait for the field manual. */
  portrait(canvas, type) {
    const c = canvas.getContext('2d'), k = canvas.width / (type === 'brute' ? 34 : 26);
    c.imageSmoothingEnabled = false;
    c.setTransform(k, 0, 0, k, canvas.width / 2 - (type === 'player' ? 3 * k : 0), canvas.height / 2);
    if (type === 'brute') c.scale(BRUTE, BRUTE);
    paintBody(c, type, 0, 0);
  }

  /** `a` blends between the previous and current simulation step (for displays faster than 60 Hz). */
  draw(sim, a, view) {
    const c = this.ctx, s = this.scale, lerp = (o, k) => o['p' + k] + (o[k] - o['p' + k]) * a;
    this.setRoom(sim.roomIndex);
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    if (view.shake && sim.shake > 0) {
      c.fillStyle = '#0b110f'; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      c.translate(Math.round(Math.sin(sim.time * 81) * sim.shake * s), Math.round(Math.cos(sim.time * 73) * sim.shake * .5 * s));
    }
    c.drawImage(this.floor, 0, 0);
    const R = (color, x, y, w, h) => this.rect(c, color, x, y, w, h);

    this.lightOn(c);
    for (const p of sim.players) if (p.hp > 0) this.glow(c, lerp(p, 'x'), lerp(p, 'y'), 92, p.id ? '#c9a27a' : '#a4c7a0', .17);
    for (const b of sim.barrels) if (!b.dead && b.fuse >= 0) this.glow(c, b.x, b.y, 34, '#ffd27a', .8);
    for (const k of sim.crates) this.glow(c, k.x, k.y, 20, k.kind === 'ammo' ? '#ecd783' : '#c5f597', .16 + Math.sin(sim.time * 4) * .07);
    this.lightOff(c);

    for (const t of sim.stains) { R(t.color, t.x - t.r, t.y - t.r, t.r * 2, t.r); R(t.color, t.x - 2, t.y - 4, 9, 9); }
    for (const b of sim.barrels) {
      if (b.dead) continue;
      R('#101b1388', b.x - 6, b.y - 5, 18, 19); R(b.fuse >= 0 ? '#fff0a0' : '#b46436', b.x - 7, b.y - 9, 14, 18); R('#e6ab5c', b.x - 6, b.y - 9, 12, 3);
      R('#503b25', b.x - 7, b.y - 3, 14, 3); R('#503b25', b.x - 7, b.y + 5, 14, 2); R('#ffdf88', b.x - 2, b.y - 1, 4, 5);
    }
    for (const k of sim.crates) {
      const ammo = k.kind === 'ammo';
      c.globalAlpha = Math.sin(sim.time * 4) * .15 + .85;
      this.frame(c, ammo ? '#ecd783' : '#c5f597', k.x - 11, k.y - 10, 22, 20);
      R(ammo ? '#b8a25e' : '#5c8555', k.x - 7, k.y - 6, 14, 12);
      if (ammo) { R('#f0e8b9', k.x - 4, k.y - 4, 2, 8); R('#f0e8b9', k.x + 1, k.y - 4, 2, 8); }
      else { R('#f0e8b9', k.x - 2, k.y - 5, 4, 10); R('#f0e8b9', k.x - 5, k.y - 2, 10, 4); }
    }
    c.globalAlpha = 1;

    // Aim guides sit under the bodies.
    for (const p of sim.players) {
      if (p.hp <= 0 || !view.playing) continue;
      const x = lerp(p, 'x'), y = lerp(p, 'y'), tint = p.id ? '#ffbd72' : '#ccec95';
      if (p.aiming && view.guide[p.id]) { c.globalAlpha = .5; for (let d = 26; d < 90; d += 11) { c.globalAlpha = .55 * (1 - d / 100); R(tint, x + Math.cos(p.face) * d - 1, y + Math.sin(p.face) * d - 1, 2, 2); } }
      else if (p.target && p.target.hp > 0) {
        const t = p.target, tx = lerp(t, 'x'), ty = lerp(t, 'y'), r = t.type === 'brute' ? 19 : 14;
        c.globalAlpha = .8;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) { R(tint, tx + sx * r - (sx > 0 ? 4 : 0), ty + sy * r, 4, 1); R(tint, tx + sx * r - (sx > 0 ? 1 : 0), ty + sy * r - (sy > 0 ? 4 : 0), 1, 4); }
      }
      c.globalAlpha = 1;
    }

    const order = this.order;
    order.length = 0;
    for (const e of sim.enemies) order.push(e);
    for (const p of sim.players) order.push(p);
    order.sort(byDepth);
    for (const p of order) {
      const x = lerp(p, 'x'), y = lerp(p, 'y');
      if (p.type) {
        if (p.tell > 0) {
          c.strokeStyle = '#ffd690'; c.lineWidth = Math.max(1, Math.round(1.5 * s)); c.beginPath(); c.arc(x * s, y * s, (14 + 8 * (.65 - p.tell)) * s, 0, TAU); c.stroke();
          c.globalAlpha = .25 * (1 - p.tell / .65); c.fillStyle = '#f4a867'; c.fill();
        }
        c.globalAlpha = p.age < .25 ? .25 + p.age * 3 : 1;
        this.body(c, x, y, p.face, p.type, 0, p.step);
        if (p.flash > 0) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = .75; this.body(c, x, y, p.face, p.type, 0, p.step); c.globalCompositeOperation = 'source-over'; }
        c.globalAlpha = 1;
        if (p.type === 'brute' && !p.dead) { R('#162019', x - 12, y - 21, 24, 3); R('#c0b579', x - 12, y - 21, 24 * Math.max(0, p.hp) / p.maxHp, 3); }
        continue;
      }
      if (p.hp <= 0) { this.text(c, sim.mode === 'deathmatch' ? String(Math.max(1, Math.ceil(p.respawn))) : 'DOWN', x, y, 12, p.id ? '#f4a867' : '#c8f07b', 'center'); continue; }
      c.globalAlpha = p.invuln > 0 && Math.sin(sim.time * 35) > 0 ? .5 : 1;
      this.body(c, x, y, p.face, 'player', p.id, p.moving ? p.step : 1);
      c.globalAlpha = 1;
      if (p.muzzle > 0) this.muzzle(c, p, x, y);
      if (sim.players.length > 1) this.text(c, 'P' + (p.id + 1), x, y - 20, 11, p.id ? '#f4a867' : '#d9f1bb', 'center');
      if (p.dry > 0 && p.ammo < WEAPONS[p.weapon].cost) this.text(c, 'NO ROUNDS', x, y + 26, 11, '#f4a867', 'center');
    }

    this.shots(c, sim, a);
    this.lightOn(c);
    for (const b of sim.bullets) {
      if (b.owner < 0) this.glow(c, b.px + (b.x - b.px) * a, b.py + (b.y - b.py) * a, 15, '#f4a867', .55);
      else if (b.blast || b.kind === 4) this.glow(c, b.px + (b.x - b.px) * a, b.py + (b.y - b.py) * a, 13, b.kind === 4 ? '#a7eee4' : '#f3d889', .4);
    }
    for (const b of sim.blasts) this.glow(c, b.x, b.y, b.r * 1.55, '#ffbf6b', (b.life / .34) * .5);
    for (const p of sim.players) if (p.hp > 0 && p.muzzle > 0) this.glow(c, lerp(p, 'x') + Math.cos(p.face) * 18, lerp(p, 'y') + Math.sin(p.face) * 18, WEAPONS[p.weapon].blast || p.weapon === 1 ? 46 : 34, '#ffd98f', p.muzzle / .06 * .5);
    this.lightOff(c);
    for (const b of sim.blasts) {
      const k = 1 - b.life / .34;
      c.beginPath(); c.arc(b.x * s, b.y * s, Math.max(.1, b.r * k * s), 0, TAU);
      c.globalAlpha = (1 - k) * .7; c.fillStyle = k < .25 ? '#fff2c4' : '#eaaa5b'; c.fill();
      c.globalAlpha = 1 - k; c.strokeStyle = '#ffefb0'; c.lineWidth = 3 * s; c.stroke();
    }
    for (const p of sim.particles) { c.globalAlpha = Math.min(1, p.life * 5); R(p.color, p.x, p.y, p.size, p.size); }
    c.globalAlpha = 1;
    this.effects(c, view.dt || 0);
    if (view.pointer && view.playing) this.frame(c, '#ccec95aa', view.pointer.x - 5, view.pointer.y - 5, 10, 10);
  }

  /** Kill pops and ricochet sparks: a few frames of punctuation on top of the simulation's own particles. */
  effects(c, dt) {
    const list = this.fx;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      f.life -= dt;
      if (f.life <= 0) continue;
      list[n++] = f;
      const k = 1 - f.life / f.span;
      if (f.kind === 'spark') {
        c.globalAlpha = 1 - k;
        this.rect(c, '#fff4cf', f.x - 1, f.y - 1 - k * 3, 2, 2 + k * 6); this.rect(c, '#ffd98f', f.x - 1 - k * 3, f.y - 1, 2 + k * 6, 2);
      } else {
        const r = f.size * (.55 + k * .9), color = f.kind === 'popE' ? '#ffd9a0' : '#e6f5c4';
        c.globalAlpha = (1 - k) * .9;
        this.frame(c, color, f.x - r, f.y - r, r * 2, r * 2, k < .5 ? 2 : 1);
        if (k < .3) { c.globalAlpha = .55 * (1 - k / .3); this.rect(c, '#ffffff', f.x - f.size * .6, f.y - f.size * .6, f.size * 1.2, f.size * 1.2); }
      }
    }
    list.length = n;
    c.globalAlpha = 1;
  }

  muzzle(c, p, x, y) {
    const cos = Math.cos(p.face), sin = Math.sin(p.face), big = WEAPONS[p.weapon].blast || p.weapon === 1 ? 1.5 : 1;
    const mx = x + cos * 19 - sin * 6, my = y + sin * 19 + cos * 6;
    c.globalAlpha = .85; this.rect(c, '#ffd27a', mx - 4 * big, my - 4 * big, 8 * big, 8 * big);
    this.rect(c, '#fff8dc', mx - 2 * big, my - 2 * big, 4 * big, 4 * big); c.globalAlpha = 1;
  }

  shots(c, sim, a) {
    const s = this.scale;
    // Tracers batched by colour into one stroke each.
    for (let pass = 0; pass < 2; pass++) {
      let any = false;
      c.beginPath();
      for (const b of sim.bullets) {
        if (b.owner < 0 || b.blast || (b.kind === 4) !== (pass === 1)) continue;
        const x = b.px + (b.x - b.px) * a, y = b.py + (b.y - b.py) * a, v = Math.hypot(b.vx, b.vy), ux = b.vx / v, uy = b.vy / v, tail = pass ? 22 : 5;
        c.moveTo((x - ux * tail) * s, (y - uy * tail) * s); c.lineTo((x + ux * 4) * s, (y + uy * 4) * s); any = true;
      }
      if (any) { c.strokeStyle = pass ? '#a7eee4' : '#f7e6aa'; c.lineWidth = (pass ? 3 : 2) * s; c.stroke(); }
    }
    for (const b of sim.bullets) {
      const x = b.px + (b.x - b.px) * a, y = b.py + (b.y - b.py) * a;
      if (b.owner < 0) {
        c.globalAlpha = .35; this.rect(c, '#f4a867', x - 5, y - 5, 10, 10); c.globalAlpha = 1;
        this.rect(c, '#f9af5c', x - 3, y - 3, 6, 6); this.rect(c, '#fff4cf', x - 1, y - 1, 2, 2);
      } else if (b.blast) {
        const v = Math.hypot(b.vx, b.vy), ux = b.vx / v, uy = b.vy / v;
        this.rect(c, '#f3d889', x - ux * 7 - 2, y - uy * 7 - 2, 4, 4);
        this.rect(c, '#1a2718', x - 5, y - 5, 10, 10); this.rect(c, b.kind === 5 ? '#e6ab5c' : '#a6ba75', x - 4, y - 4, 8, 8); this.rect(c, '#fff0a0', x - 1, y - 1, 2, 2);
      }
    }
  }
}
const byDepth = (a, b) => a.y - b.y;

/* Pure, deterministic simulation. No DOM, no audio, no timers: feed it a fixed
   dt and per-player inputs, read its state, drain its events.
   A straight port of the original browser game; the RNG call order is preserved,
   so the same seed and inputs reproduce the original run (tests/parity.test.mjs). */
import { W, H, ROOMS, WEAPONS, FOES, MAX_AMMO, MAX_HP, MAX_ALIVE, STREAK_TIME } from './data.js';

const COLS = 40, ROWS = 25, CELL = 16, FAR = 32767;
const BUCKET = 24, BCOLS = 29, BROWS = 19; // one empty bucket of margin on every side
const MAX_PARTICLES = 350, MAX_STAINS = 100;
const DIRX = [1, -1, 0, 0], DIRY = [0, 0, 1, -1];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const near = (a, b, r) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy < r * r; };

/** One player's intent for a step. `aim` uses `angle` (independent aim); `auto` fires at the nearest threat. */
export const makeInput = () => ({ mx: 0, my: 0, fire: false, aim: false, angle: 0, auto: false });

export class Sim {
  constructor() {
    this.events = [];
    this.walk = new Uint8Array(COLS * ROWS);
    this.bfs = new Int16Array(COLS * ROWS);
    this.flow = [new Int16Array(COLS * ROWS), new Int16Array(COLS * ROWS)];
    this.bStart = new Int16Array(BCOLS * BROWS + 1);
    this.bFill = new Int16Array(BCOLS * BROWS);
    this.bItems = [];
    this.bCell = [];
    this.pool = [];
    this.particles = [];
    this.start('solo', 0);
    this.events.length = 0;
  }

  start(mode, roomIndex) {
    this.mode = mode;
    this.roomIndex = roomIndex;
    this.room = ROOMS[roomIndex];
    this.seed = 749 + roomIndex * 337;
    this.wave = 0; this.score = 0; this.kills = 0; this.time = 0;
    this.mult = 1; this.peak = 1; this.multTime = 0; this.unlocked = 0;
    this.enemies = []; this.bullets = []; this.blasts = []; this.stains = [];
    while (this.particles.length) this.pool.push(this.particles.pop());
    this.queue = []; this.spawnTimer = 0; this.navTimer = 0; this.breakTime = 0;
    this.crateTimer = 5; this.dmTime = 180; this.maxEnemies = 0; this.enemyId = 0;
    this.shake = 0; this.over = false; this.winner = -1; this.cleared = 0;
    this.events.length = 0;
    for (const f of this.flow) f.fill(FAR);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) this.walk[y * COLS + x] = this.blocked(x * CELL + 8, y * CELL + 8, 7) ? 0 : 1;
    this.players = this.room.spawn.slice(0, mode === 'solo' ? 1 : 2).map((p, i) => ({
      x: p.x, y: p.y, px: p.x, py: p.y, id: i, hp: MAX_HP, ammo: 48, invuln: 1.2, face: i ? Math.PI : 0,
      cool: 0, weapon: 0, kills: 0, respawn: 0, reserve: 0, step: 0,
      tally: 0, muzzle: 0, moving: false, aiming: false, target: null, dry: 0,
    }));
    this.barrels = this.room.barrels.map(p => ({ x: p.x, y: p.y, dead: false, fuse: -1, owner: -1 }));
    this.crates = [{ x: 80, y: 200, kind: 'ammo' }, { x: 560, y: 200, kind: 'ammo' }];
    this.toast(mode === 'deathmatch' ? 'FIRST TO FIVE / 3 MINUTES' : 'HOLD THE LINE', 2.5);
    if (mode !== 'deathmatch') this.nextWave();
    else { this.unlocked = 2; for (const p of this.players) p.weapon = 1; }
  }

  emit(t, a = 0, b = 0) { this.events.push({ t, a, b }); }
  sfx(id, n = 0) { this.emit('sfx', id, n); }
  toast(text, duration = 2.6) { this.emit('toast', text, duration); }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; }
  get left() { return this.queue.length + this.enemies.length; }

  nextWave() {
    const wave = ++this.wave, back = wave - 1;
    const count = Math.min(160, 8 + 4 * back + Math.floor(back ** 2 / 5));
    this.queue = Array.from({ length: count }, (_, i) =>
      wave >= 5 && i % 17 === 0 ? 'brute' : wave >= 3 && i % 9 === 0 ? 'ember' : wave >= 2 && i % 5 === 0 ? 'runner' : 'husk');
    this.spawnTimer = 1; this.breakTime = 0;
    let revived = false;
    for (const p of this.players) {
      if (p.hp <= 0) {
        const s = this.room.spawn[p.id];
        p.x = p.px = s.x; p.y = p.py = s.y; p.hp = 65; p.invuln = 2; revived = true;
        this.toast('PARTNER BACK IN THE FIGHT');
      } else p.hp = Math.min(MAX_HP, p.hp + (wave > 1 ? 10 : 0));
      p.ammo = Math.min(MAX_AMMO, p.ammo + (wave > 1 ? 24 : 0));
    }
    if (wave > 1 && wave % 3 === 1) for (const b of this.room.barrels) {
      if (!this.barrels.some(o => !o.dead && Math.hypot(o.x - b.x, o.y - b.y) < 8) && this.players.every(s => !(Math.hypot(s.x - b.x, s.y - b.y) <= 70))) this.barrels.push({ x: b.x, y: b.y, dead: false, fuse: -1, owner: -1 });
    }
    this.toast('WAVE ' + String(wave).padStart(2, '0') + (wave === 3 ? ' / EMBERS INBOUND' : wave === 5 ? ' / HEAVY CONTACT' : '') + (revived ? '\nPARTNER BACK IN THE FIGHT' : ''));
    this.sfx('wave');
    this.emit('wave', wave);
  }

  blocked(x, y, r = 7) {
    if (x < 18 || x > W - 18 || y < 18 || y > H - 18) return true;
    const obs = this.room.obstacles;
    for (let i = 0; i < obs.length; i++) { const o = obs[i]; if (x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h) return true; }
    return false;
  }
  move(p, dx, dy, r = 7) {
    if (!this.blocked(p.x + dx, p.y, r)) p.x += dx;
    if (!this.blocked(p.x, p.y + dy, r)) p.y += dy;
  }
  freeSpot() {
    for (let n = 0; n < 60; n++) {
      const p = { x: 32 + this.rnd() * 576, y: 48 + this.rnd() * 320 };
      if (!this.blocked(p.x, p.y, 14) && this.players.every(s => Math.hypot(p.x - s.x, p.y - s.y) > 40)) return p;
    }
    return { x: 80, y: 200 };
  }

  spawn(type) {
    let x = 0, y = 0;
    for (let n = 0; n < 20; n++) {
      const edge = Math.floor(this.rnd() * 4);
      if (edge === 0) { x = 22; y = 32 + this.rnd() * 336; }
      else if (edge === 1) { x = 618; y = 32 + this.rnd() * 336; }
      else if (edge === 2) { x = 32 + this.rnd() * 576; y = 22; }
      else { x = 32 + this.rnd() * 576; y = 378; }
      if (this.players.every(s => s.hp <= 0 || Math.hypot(s.x - x, s.y - y) > 105) && !this.blocked(x, y)) break;
    }
    const foe = FOES[type];
    this.enemies.push({
      x, y, px: x, py: y, id: ++this.enemyId, type, hp: foe.hp, maxHp: foe.maxHp,
      speed: Math.min(72, 34 + (this.wave - 1) * 1.8) * foe.pace,
      cool: 1.4 + this.rnd(), tell: 0, flash: 0, dead: false, face: 0, step: this.enemyId * 1.7, age: 0,
    });
    if (type === 'ember') this.sfx('special');
    this.maxEnemies = Math.max(this.maxEnemies, this.enemies.length);
  }

  recalcFlow() {
    const { walk, bfs } = this;
    for (const p of this.players) {
      const f = this.flow[p.id].fill(FAR);
      let head = 0, tail = 0;
      bfs[tail++] = clamp(Math.floor(p.y / CELL), 0, ROWS - 1) * COLS + clamp(Math.floor(p.x / CELL), 0, COLS - 1);
      f[bfs[0]] = 0;
      while (head < tail) {
        const id = bfs[head++], x = id % COLS, y = (id - x) / COLS, next = f[id] + 1;
        for (let d = 0; d < 4; d++) {
          const nx = x + DIRX[d], ny = y + DIRY[d], ni = ny * COLS + nx;
          if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS || !walk[ni] || f[ni] <= next) continue;
          f[ni] = next; bfs[tail++] = ni;
        }
      }
    }
  }

  /** Nearest threat to a player: a rival in deathmatch, otherwise the closest enemy. */
  threat(p) {
    const list = this.mode === 'deathmatch' ? this.players : this.enemies;
    let best = null, bd = Infinity;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t === p || t.hp <= 0) continue;
      const dx = p.x - t.x, dy = p.y - t.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  cycle(i, step = 1) {
    const p = this.players[i];
    if (!p || p.hp <= 0) return;
    this.select(i, (p.weapon + step + this.unlocked + 1) % (this.unlocked + 1));
  }
  select(i, weapon) {
    const p = this.players[i];
    if (!p || p.hp <= 0 || weapon < 0 || weapon > this.unlocked) return;
    p.weapon = weapon; p.dry = 0;
    this.toast((this.players.length > 1 ? 'P' + (i + 1) + ' / ' : '') + WEAPONS[weapon].name.toUpperCase(), 1.2);
    this.sfx('ui');
  }

  shoot(p, angle) {
    const w = WEAPONS[p.weapon];
    if (p.ammo < w.cost) { p.cool = .22; p.dry = .6; this.sfx('empty'); return; }
    p.ammo -= w.cost; p.cool = w.delay; p.face = angle; p.muzzle = .06;
    for (let i = 0; i < w.shots; i++) {
      const a = angle + (i - (w.shots - 1) / 2) * w.spread + (p.weapon === 2 ? (this.rnd() - .5) * w.spread : 0);
      const vx = Math.cos(a), vy = Math.sin(a), x = p.x + vx * 13, y = p.y + vy * 13;
      this.bullets.push({ x, y, px: x, py: y, vx: vx * w.speed, vy: vy * w.speed, life: w.blast ? 1 : 1.6, owner: p.id, damage: w.damage, blast: w.blast, pierce: w.pierce, hit: w.pierce ? [] : null, kind: p.weapon });
    }
    for (let n = 0; n < 3; n++) this.particle(p.x + Math.cos(angle) * 17, p.y + Math.sin(angle) * 17, Math.cos(angle) * 40 + (this.rnd() - .5) * 30, Math.sin(angle) * 40 + (this.rnd() - .5) * 30, .07, '#ffe9a7', 3);
    this.sfx('shot', p.weapon);
  }

  hurt(p, amount, owner = -1) {
    if (p.hp <= 0 || p.invuln > 0) return;
    const dm = this.mode === 'deathmatch';
    p.hp = Math.max(0, p.hp - amount);
    p.invuln = dm ? .18 : .8;
    if (!dm) { this.mult = 1; this.multTime = 0; }
    this.shake = Math.max(this.shake, 2.5);
    this.sfx('hurt'); this.emit('hurt', p.id, amount);
    if (p.hp > 0) return;
    this.sfx('death'); this.emit('down', p.id);
    this.burst(p, '#b8c5ab', 16);
    if (dm) {
      p.respawn = 1.4;
      if (owner >= 0 && owner !== p.id) {
        const o = this.players[owner];
        o.kills++;
        if (o.kills >= 5 || (this.dmTime <= 0 && o.kills > this.players[1 - o.id].kills)) this.finish(owner);
      }
    } else if (this.players.length === 2) this.toast('P' + (p.id + 1) + ' DOWN / CLEAR THE WAVE TO REVIVE', 2);
  }

  kill(e, owner) {
    if (e.dead) return;
    e.dead = true; this.kills++;
    if (owner >= 0) this.players[owner].tally++;
    this.emit('kill', e, owner);
    this.score += 100 * this.mult * FOES[e.type].worth;
    this.mult = Math.min(99, this.mult + 1); this.peak = Math.max(this.peak, this.mult); this.multTime = STREAK_TIME;
    let tier = 0;
    for (let i = 0; i < WEAPONS.length; i++) if (this.peak >= WEAPONS[i].unlock) tier = i;
    if (tier > this.unlocked) {
      this.unlocked = tier;
      for (const p of this.players) p.weapon = tier;
      this.toast(WEAPONS[tier].name.toUpperCase() + ' UNLOCKED');
      this.sfx('unlock'); this.emit('unlock', tier);
    }
    const ember = e.type === 'ember';
    this.burst(e, ember ? '#e99b51' : '#7b9656', 7);
    this.stain(e.x, e.y, 5 + this.rnd() * 6, ember ? '#684530' : '#354827');
    if (this.kills % 5 === 0 && this.crates.length < 7) this.crates.push({ x: e.x, y: e.y, kind: this.kills % 15 === 0 ? 'health' : 'ammo' });
    this.sfx('hit');
  }

  stain(x, y, r, color) { this.stains.push({ x, y, r, color }); if (this.stains.length > MAX_STAINS) this.stains.shift(); }

  particle(x, y, vx, vy, life, color, size) {
    const list = this.particles;
    const p = list.length >= MAX_PARTICLES ? list[(this.recycle = ((this.recycle || 0) + 1) % MAX_PARTICLES)] : this.pool.pop() || {};
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.color = color; p.size = size;
    if (list.length < MAX_PARTICLES) list.push(p);
  }
  burst(p, color, n) {
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2, s = 15 + this.rnd() * 65, life = .2 + this.rnd() * .35, size = 2 + this.rnd() * 2;
      this.particle(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s, life, color, size);
    }
  }

  explode(p, radius, damage, owner = -1, spareOwner = true) {
    this.blasts.push({ x: p.x, y: p.y, r: radius, life: .34 });
    this.shake = Math.max(this.shake, 5);
    this.sfx('explode'); this.emit('explode', radius);
    this.burst(p, '#f5b666', 22);
    this.stain(p.x, p.y, radius * .2, '#141a14');
    for (const e of this.enemies) if (!e.dead && near(p, e, radius)) { e.hp -= damage; if (e.hp <= 0) this.kill(e, owner); else e.flash = .13; }
    for (const s of this.players) if ((!spareOwner || s.id !== owner) && near(p, s, radius * .8)) this.hurt(s, 25, owner);
    for (const b of this.barrels) if (!b.dead && b.fuse < 0 && near(p, b, radius)) { b.fuse = .12; b.owner = owner; }
  }

  finish(winner = -1) {
    if (this.over) return;
    this.over = true; this.winner = winner;
    this.sfx('death'); this.emit('over', winner);
  }

  update(dt, inputs) {
    this.time += dt;
    if (this.mode === 'deathmatch') this.dmTime -= dt;
    for (const p of this.players) this.stepPlayer(p, inputs[p.id], dt);
    if (this.mode !== 'deathmatch') this.stepHorde(dt);
    this.stepBullets(dt);
    this.enemies = compact(this.enemies, alive);
    for (let i = 0; i < this.barrels.length; i++) {
      const b = this.barrels[i];
      if (!b.dead && b.fuse >= 0) { b.fuse -= dt; if (b.fuse <= 0) { b.dead = true; this.explode(b, 55, 12, b.owner, false); } }
    }
    compact(this.barrels, alive);
    this.stepCrates(dt);
    this.stepEffects(dt);
    if (this.mult > 1) { this.multTime -= dt; if (this.multTime <= 0) { this.mult--; this.multTime = 1.2; } }
    if (this.over) return;
    if (this.mode === 'deathmatch') {
      const [a, b] = this.players;
      if (this.dmTime <= 0 && a.kills !== b.kills) this.finish(a.kills > b.kills ? 0 : 1);
      else if (this.dmTime <= 0 && this.dmTime + dt > 0) this.toast('SUDDEN DEATH / NEXT KILL WINS', 4);
    } else if (this.players.every(p => p.hp <= 0)) this.finish();
    else if (!this.queue.length && !this.enemies.length) {
      if (this.cleared !== this.wave) { this.cleared = this.wave; this.toast('WAVE ' + String(this.wave).padStart(2, '0') + ' CLEAR', 1.8); this.sfx('clear'); this.emit('clear', this.wave); }
      this.breakTime += dt; if (this.breakTime > 2.5) this.nextWave();
    }
  }

  /** Cosmetic-only step, so debris settles behind the game-over screen. */
  coast(dt) { this.time += dt; this.settle(); this.stepEffects(dt); }
  settle() { for (const l of [this.players, this.enemies, this.bullets]) for (const o of l) { o.px = o.x; o.py = o.y; } }

  stepPlayer(p, input, dt) {
    p.px = p.x; p.py = p.y; p.moving = false; p.aiming = false; p.target = null;
    p.muzzle = Math.max(0, p.muzzle - dt); p.dry = Math.max(0, p.dry - dt);
    if (p.hp <= 0) {
      if (this.mode !== 'deathmatch') return;
      p.respawn -= dt;
      if (p.respawn <= 0) {
        const s = this.room.spawn[p.id];
        p.x = p.px = s.x; p.y = p.py = s.y; p.hp = MAX_HP; p.ammo = 48; p.invuln = 1.4;
        this.toast('P' + (p.id + 1) + ' BACK IN', 1);
      }
      return;
    }
    p.invuln = Math.max(0, p.invuln - dt); p.cool -= dt; p.reserve += dt;
    if (p.ammo < 12 && p.reserve >= 1.1) { p.ammo++; p.reserve = 0; }
    let dx = input.mx, dy = input.my;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      dx /= Math.max(1, len); dy /= Math.max(1, len);
      this.move(p, dx * 125 * dt, dy * 125 * dt);
      p.face = Math.atan2(dy, dx); p.step += dt * 12 * Math.min(1, len); p.moving = true;
    }
    let angle = p.face;
    if (input.auto) { const t = this.threat(p); if (t) { angle = Math.atan2(t.y - p.y, t.x - p.x); p.target = t; } }
    else if (input.aim) { angle = input.angle; p.aiming = true; }
    // Hold the aim direction between shots instead of snapping back to the walking direction.
    if (p.target || p.aiming) p.face = angle;
    if ((input.fire || input.auto) && p.cool <= 0) this.shoot(p, angle);
  }

  stepHorde(dt) {
    this.spawnTimer -= dt;
    if (this.queue.length && this.spawnTimer <= 0 && this.enemies.length < MAX_ALIVE) { this.spawn(this.queue.shift()); this.spawnTimer = Math.max(.16, 1.05 - this.wave * .055); }
    this.navTimer -= dt;
    if (this.navTimer <= 0) { this.recalcFlow(); this.navTimer = .28; }
    this.fillBuckets();
    const { enemies, players } = this;
    for (let n = 0; n < enemies.length; n++) {
      const e = enemies[n];
      e.px = e.x; e.py = e.y;
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt); e.age += dt;
      let target = null, bd = Infinity;
      for (const p of players) if (p.hp > 0) { const d = Math.hypot(p.x - e.x, p.y - e.y); if (d < bd) { target = p; bd = d; } }
      if (!target) continue;
      const angle = Math.atan2(target.y - e.y, target.x - e.x);
      e.face = angle;
      let mx = Math.cos(angle), my = Math.sin(angle);
      if (this.blocked(e.x + mx * 25, e.y + my * 25, 8)) {
        const f = this.flow[target.id], gx = clamp(Math.floor(e.x / CELL), 0, COLS - 1), gy = clamp(Math.floor(e.y / CELL), 0, ROWS - 1);
        let best = f[gy * COLS + gx], tx = -1, ty = 0;
        for (let d = 0; d < 4; d++) {
          const x = gx + DIRX[d], y = gy + DIRY[d];
          if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue;
          const v = f[y * COLS + x];
          if (v < best) { best = v; tx = x * CELL + 8; ty = y * CELL + 8; }
        }
        if (tx >= 0) { const d = Math.hypot(e.x - tx, e.y - ty) || 1; mx = (tx - e.x) / d; my = (ty - e.y) / d; }
      }
      if (e.type === 'ember') {
        e.cool -= dt;
        if (e.tell > 0) {
          e.tell -= dt;
          if (e.tell <= 0) {
            const a = Math.atan2(target.y - e.y, target.x - e.x);
            this.bullets.push({ x: e.x, y: e.y, px: e.x, py: e.y, vx: Math.cos(a) * 145, vy: Math.sin(a) * 145, life: 3, owner: -1, damage: 14, blast: 0, pierce: 0, hit: null, kind: -1 });
            this.sfx('ember');
            e.cool = 2.4;
          }
        } else if (e.cool <= 0 && bd < 290) e.tell = .65;
        if (bd < 165 || e.tell > 0) { mx = 0; my = 0; }
      }
      const brute = e.type === 'brute';
      this.move(e, mx * e.speed * dt, my * e.speed * dt, brute ? 10 : 7);
      if (mx || my) e.step += e.speed * dt * .14;
      this.separate(e, brute, dt);
      const reach = brute ? 18 : 14;
      for (const p of players) if (p.hp > 0 && near(e, p, reach)) this.hurt(p, brute ? 18 : 10);
    }
  }

  /* Uniform grid as a counting sort into reused arrays (the original built a Map of arrays each step). */
  fillBuckets() {
    const { enemies, bStart, bFill, bItems, bCell } = this, n = enemies.length;
    bStart.fill(0);
    for (let i = 0; i < n; i++) {
      const c = (Math.floor(enemies[i].y / BUCKET) + 1) * BCOLS + Math.floor(enemies[i].x / BUCKET) + 1;
      bCell[i] = c; bStart[c + 1]++;
    }
    for (let c = 0; c < bFill.length; c++) { bStart[c + 1] += bStart[c]; bFill[c] = bStart[c]; }
    for (let i = 0; i < n; i++) bItems[bFill[bCell[i]]++] = enemies[i];
    bItems.length = n;
  }
  separate(e, brute, dt) {
    const { bStart, bItems } = this;
    const bx = Math.floor(e.x / BUCKET) + 1, by = Math.floor(e.y / BUCKET) + 1;
    for (let yy = by - 1; yy <= by + 1; yy++) for (let xx = bx - 1; xx <= bx + 1; xx++) {
      const c = yy * BCOLS + xx;
      for (let i = bStart[c], end = bStart[c + 1]; i < end; i++) {
        const o = bItems[i];
        if (o === e || o.dead) continue;
        const dx = e.x - o.x, dy = e.y - o.y, min = brute || o.type === 'brute' ? 19 : 13;
        if (dx > min || dx < -min || dy > min || dy < -min) continue;
        const d = Math.hypot(dx, dy);
        if (d > 0 && d < min) this.move(e, dx / d * 25 * dt, dy / d * 25 * dt);
      }
    }
  }

  stepBullets(dt) {
    const { bullets, enemies, barrels, players } = this, dm = this.mode === 'deathmatch';
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.px = b.x; b.py = b.y; b.life -= dt;
      let dead = b.life <= 0;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / 6));
      for (let st = 0; st < steps && !dead; st++) {
        b.x += b.vx * dt / steps; b.y += b.vy * dt / steps;
        if (this.blocked(b.x, b.y, 2)) { dead = true; if (!b.blast) this.emit('spark', b.x, b.y); break; }
        for (const barrel of barrels) if (!barrel.dead && barrel.fuse < 0 && near(b, barrel, 11)) { barrel.fuse = .12; barrel.owner = b.owner; dead = true; break; }
        if (dead) break;
        if (b.owner >= 0) for (let k = 0; k < enemies.length; k++) {
          const e = enemies[k], r = e.type === 'brute' ? 14 : 10, dx = b.x - e.x, dy = b.y - e.y;
          if (e.dead || dx * dx + dy * dy > r * r || (b.hit && b.hit.includes(e.id))) continue;
          e.hp -= b.damage; e.flash = .10;
          if (b.hit) b.hit.push(e.id);
          if (e.hp <= 0) this.kill(e, b.owner);
          if (b.pierce-- > 0) continue;
          dead = true; break;
        }
        if (!dead && (b.owner < 0 || dm)) for (const p of players) {
          if (p.id === b.owner || p.hp <= 0 || !near(p, b, 10)) continue;
          this.hurt(p, b.owner < 0 ? 14 : Math.max(8, b.damage * 14), b.owner);
          dead = true; break;
        }
      }
      if (dead) { if (b.blast) this.explode(b, b.blast, b.damage, b.owner); bullets.splice(i, 1); }
    }
  }

  stepCrates(dt) {
    const { crates, players } = this;
    this.crateTimer = Math.max(0, this.crateTimer - dt);
    if (this.crateTimer === 0 && crates.length < 3) { const s = this.freeSpot(); crates.push({ x: s.x, y: s.y, kind: 'ammo' }); this.crateTimer = 6; }
    for (let i = crates.length - 1; i >= 0; i--) for (const p of players) {
      const c = crates[i];
      if (p.hp <= 0 || !near(p, c, 18)) continue;
      if (c.kind === 'health' ? p.hp >= MAX_HP : p.ammo >= MAX_AMMO) continue;
      const health = c.kind === 'health';
      if (health) p.hp = Math.min(MAX_HP, p.hp + 25); else p.ammo = Math.min(MAX_AMMO, p.ammo + 32);
      this.sfx('pickup'); this.emit('pickup', p.id, c.kind);
      this.burst(c, health ? '#d1f99a' : '#f4d075', 5);
      crates.splice(i, 1);
      break;
    }
  }

  stepEffects(dt) {
    const { particles, blasts } = this;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) { this.pool.push(p); particles[i] = particles[particles.length - 1]; particles.pop(); }
    }
    for (let i = blasts.length - 1; i >= 0; i--) { blasts[i].life -= dt; if (blasts[i].life <= 0) blasts.splice(i, 1); }
    this.shake = Math.max(0, this.shake - dt * 12);
  }
}

const alive = o => !o.dead;
function compact(list, keep) {
  let n = 0;
  for (let i = 0; i < list.length; i++) if (keep(list[i])) list[n++] = list[i];
  list.length = n;
  return list;
}

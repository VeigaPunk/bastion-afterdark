/* DOM menus, HUD and layout. Emits action names; never touches the simulation. */
import { W, H, ROOMS, WEAPONS } from './data.js';

const $ = (s, r = document) => r.querySelector(s);
const MODE_NAMES = { solo: 'SOLO SURVIVAL', coop: 'LOCAL CO-OP', deathmatch: 'LOCAL DEATHMATCH' };
const fmt = n => n.toLocaleString('en-US');
const kills = n => n + (n === 1 ? ' KILL' : ' KILLS');
const btn = (label, action, cls = '') => `<button class="${cls}" data-action="${action}">${label}</button>`;
const bar = (eyebrow, title, back) => `<header class="bar-top">${btn('<span aria-hidden="true">←</span> BACK', back, 'back')}<div><div class="eyebrow">${eyebrow}</div><h2>${title}</h2></div></header>`;

const roomMap = r => `<svg class="room-map" viewBox="0 0 640 400" aria-hidden="true"><rect class="ground" x="10" y="10" width="620" height="380" style="fill:${r.color}"/>` +
  '<path class="gate" d="M270 14h100M270 386h100M14 155v90M626 155v90"/>' +
  r.obstacles.map(o => `<rect class="shade" x="${o.x + 7}" y="${o.y + 9}" width="${o.w}" height="${o.h}"/><rect class="cover" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}"/>`).join('') +
  r.barrels.map(b => `<rect class="drum" x="${b.x - 9}" y="${b.y - 11}" width="18" height="22"/>`).join('') +
  `<rect class="you" x="${r.spawn[0].x - 11}" y="${r.spawn[0].y - 11}" width="22" height="22"/></svg>`;

const CONTROL_HINTS = {
  touch: { solo: 'Left thumb moves · right thumb aims and fires · AUTO fires at the nearest threat', lefty: 'Right thumb moves · left thumb aims and fires · AUTO fires at the nearest threat', duo: 'P1 holds the left end, P2 the right · FIRE aims at the nearest threat' },
  pad: { solo: 'Left stick moves · right stick aims and fires · R2 fires ahead · L1 / R1 weapon', duo: 'Controller 1 is P1, controller 2 is P2 · right stick aims and fires · L1 / R1 weapon' },
  keys: { solo: 'WASD or arrows move · mouse aims and fires · Space fires · Q weapon · Esc pauses', duo: 'P1 WASD + Space, Q weapon · P2 arrows + Num 0, I J K L aims and fires' },
};

export class UI {
  constructor({ options, records, onAction, onOption, portrait, version }) {
    Object.assign(this, { options, records, onAction, onOption, portrait, version });
    this.panel = $('#panel'); this.hud = $('#hud'); this.controls = $('#controls'); this.toastEl = $('#toast'); this.countEl = $('#count');
    this.native = { l: 0, t: 0, r: 0, b: 0 };
    this.fields = {};
    for (const el of this.hud.querySelectorAll('[data-f]')) this.fields[el.dataset.f] = el;
    this.fields.gunA = $('.weapon[data-player="0"] i'); this.fields.gunB = $('.weapon[data-player="1"] i');
    this.cache = {};
    this.panel.addEventListener('click', e => {
      const b = e.target.closest('[data-action],[data-toggle]');
      if (!b || this.guardUntil > performance.now()) return;
      if (b.dataset.toggle) this.toggle(b);
      else if (b.dataset.confirm && !b.classList.contains('arm')) this.arm(b);
      else onAction(b.dataset.action);
    });
    this.panel.addEventListener('input', e => { if (e.target.dataset.range) this.range(e.target); });
    $('#pause').addEventListener('click', e => { e.currentTarget.blur(); onAction('pause'); });
    addEventListener('pointerdown', () => document.body.classList.remove('nav-ring'), true);
  }

  /* ---------- screens ---------- */
  show(screen, data = {}) {
    this.screen = screen;
    document.body.dataset.screen = screen;
    const playing = screen === 'playing';
    this.panel.hidden = playing;
    this.controls.hidden = !playing;
    this.hud.hidden = !['playing', 'paused', 'over'].includes(screen) && !(screen === 'settings' && data.inRun);
    if (!playing) this.toast('', 0);
    if (playing) { document.activeElement?.blur?.(); return; }
    this.panel.innerHTML = this[screen](data);
    this.panel.scrollTop = 0;
    // Thumbs are still down when a run ends: ignore taps for a beat so nothing is chosen by accident.
    this.guardUntil = screen === 'over' ? performance.now() + 900 : 0;
    for (const c of this.panel.querySelectorAll('canvas[data-portrait]')) this.portrait(c, c.dataset.portrait);
    if (document.body.classList.contains('nav-ring')) this.focusDefault();
  }

  /** Destructive choices take two presses: the first one arms the button for a few seconds. */
  arm(b) {
    for (const o of this.panel.querySelectorAll('.arm')) this.disarm(o);
    b.dataset.label = b.textContent; b.textContent = b.dataset.confirm; b.classList.add('arm');
    clearTimeout(this.armTimer);
    this.armTimer = setTimeout(() => this.disarm(b), 2600);
  }
  disarm(b) { if (b.classList.contains('arm')) { b.classList.remove('arm'); b.textContent = b.dataset.label; } }

  title() {
    const card = (no, action, name, text) => btn(`<span class="mode-no">${no}</span><b>${name}</b><small>${text}</small>`, action, 'card');
    return `<div class="title"><div class="brand"><div class="eyebrow">THE NIGHT SHIFT NEVER ENDS</div><h1>BASTION<br><em>AFTERDARK</em></h1>
      <p>Hold your ground. Feed the streak. Bring a friend.</p><div class="best">PERSONAL BEST <b>${fmt(this.records.best)}</b> / WAVE <b>${this.records.wave}</b></div>
      <div class="row">${btn('FIELD MANUAL', 'help')}${btn('SETTINGS', 'settings')}</div></div>
      <div class="modes">${card('01 / SURVIVAL', 'solo', 'Solo survivor', 'One defender. Endless waves. How long can you hold?')}
      ${card('02 / TWO PLAYERS', 'coop', 'Local co-op', 'Share this screen or two controllers. Survive together.')}
      ${card('03 / TWO PLAYERS', 'deathmatch', 'Deathmatch', 'First to five. Three minutes. Settle it in the yard.')}</div></div>${this.version ? `<div class="version">${this.version === 'web' ? 'WEB BUILD' : 'V' + this.version}</div>` : ''}`;
  }
  room({ mode, scheme }) {
    this.roomMode = mode;
    return `<div class="sheet">${bar(MODE_NAMES[mode], 'Choose your ground', 'title')}
      <div class="rooms">${ROOMS.map((r, i) => btn(`${roomMap(r)}<b>${r.name}</b><small>${r.tag}</small>`, 'room' + i, 'card')).join('')}</div>
      <p class="hint">${this.hintText(mode, scheme)}</p></div>`;
  }
  hintText(mode, scheme) {
    if (scheme === 'touch' && mode === 'solo' && this.options.lefty) return CONTROL_HINTS.touch.lefty;
    return CONTROL_HINTS[scheme][mode === 'solo' ? 'solo' : 'duo'];
  }
  roomHint(scheme) {
    const el = this.panel.querySelector('.hint');
    if (this.screen === 'room' && el) el.textContent = this.hintText(this.roomMode, scheme);
  }
  help() {
    const foe = (type, name, text) => `<li><canvas width="96" height="96" data-portrait="${type}"></canvas><div><b>${name}</b><span>${text}</span></div></li>`;
    return `<div class="sheet">${bar('FIELD MANUAL', 'Keep moving. Keep the streak.', 'title')}
      <div class="manual">
        <article><h3>TOUCH</h3><p><b>Left thumb</b> moves. The stick appears wherever your thumb lands.</p><p><b>Right thumb</b> aims, and fires while you push. Hold <b>AUTO</b> instead to fire at the nearest threat.</p><p>Tap the <b>weapon</b> plate to cycle your arsenal. Two players: P1 takes the left end, P2 the right, and FIRE aims for you.</p></article>
        <article><h3>CONTROLLER</h3><p><b>Left stick</b> moves, <b>right stick</b> aims and fires. <b>R2 / RT</b> or <b>✕ / A</b> fires where you face.</p><p><b>L1 / R1</b> cycle weapons. <b>Options / Start</b> pauses. Controller 1 is P1, controller 2 is P2.</p><p class="dim">Keyboard: WASD, mouse or Space, Q weapon. P2 arrows, Num 0, I J K L.</p></article>
        <article><h3>THE STREAK</h3><p>Quick kills build your multiplier. The bar under it is the time you have left; a hit resets it to ×1.</p><ul class="arsenal">${WEAPONS.map(w => `<li><span>${w.name}</span><i>${w.cost} RDS</i><b>×${w.unlock}</b></li>`).join('')}</ul></article>
        <article><h3>THE HORDE</h3><ul class="foes">${foe('husk', 'Husk', 'Slow. Never alone.')}${foe('runner', 'Runner', 'From wave 2. Closes fast.')}${foe('ember', 'Ember caster', 'From wave 3. The bright ring means it is about to fire.')}${foe('brute', 'Brute', 'From wave 5. Heavy hits, long health bar.')}</ul></article>
        <article><h3>SUPPLIES</h3><p><b class="gold">Gold crates</b> restore 32 rounds. <b class="lime">Green kits</b> restore 25 health. An emergency reserve slowly refills you below 12 rounds.</p><p><b class="orange">Orange fuel drums</b> chain-explode, and hurt any defender standing close.</p></article>
        <article><h3>TWO PLAYERS</h3><p><b>Co-op:</b> a fallen partner returns when you clear the wave. If you both fall, the shift is over.</p><p><b>Deathmatch:</b> first to five kills, or the lead after three minutes. A tie goes to sudden death.</p></article>
      </div></div>`;
  }
  settings() {
    const o = this.options;
    const range = (k, label) => `<label class="set"><span>${label}</span><input type="range" min="0" max="100" step="5" value="${Math.round(o[k] * 100)}" data-range="${k}" aria-label="${label}" style="--v:${Math.round(o[k] * 100)}%"><output>${Math.round(o[k] * 100)}</output></label>`;
    const toggle = (k, label, note) => `<button class="set" role="switch" aria-checked="${o[k]}" data-toggle="${k}"><span>${label}<small>${note}</small></span><i class="switch"></i></button>`;
    return `<div class="sheet">${bar('MAKE YOURSELF AT HOME', 'Settings', 'settingsdone')}<div class="settings">
      ${range('volume', 'Master volume')}${range('music', 'Music')}
      ${toggle('shake', 'Screen shake', 'Kick on hits and explosions')}${toggle('haptics', 'Haptics', 'Vibrate on hits, blasts and unlocks')}
      ${toggle('lefty', 'Left-handed layout', 'Solo: move right, aim left')}${toggle('assist', 'Auto-fire assist', 'Touch: fire at close threats by itself')}</div></div>`;
  }
  paused({ mode, wave, score, room, kills }) {
    return `<div class="center"><div class="eyebrow">TAKE A BREATH</div><h2>Holding the line</h2>
      <p>${room} · ${mode === 'deathmatch' ? kills.join(' : ') : `Wave ${wave} · ${fmt(score)}`}<br>Your run is frozen. Resume when you are ready.</p>
      <div class="row stack">${btn('RESUME', 'resume', 'primary')}<button data-action="restart" data-confirm="SURE? RESTART">RESTART</button>${btn('SETTINGS', 'settings')}<button data-action="title" data-confirm="SURE? END RUN">MAIN MENU</button></div></div>`;
  }
  over({ mode, winner, score, wave, kills, peak, players, newBest, newWave }) {
    const stat = (v, k, hot) => `<div class="${hot ? 'hot' : ''}"><strong>${v}</strong><span>${k}</span></div>`;
    const dm = mode === 'deathmatch', r = this.records;
    return `<div class="center"><div class="eyebrow">${dm ? 'MATCH COMPLETE' : 'THE NIGHT CLAIMS ANOTHER'}</div><h2>${dm ? `Player ${winner + 1} wins` : 'The bastion falls'}</h2>
      ${newBest || newWave ? `<div class="record">${newBest ? 'NEW RECORD' : 'BEST WAVE YET'}</div>` : ''}
      <div class="stats">${dm ? stat(`${players[0].kills} — ${players[1].kills}`, 'FINAL SCORE') : stat(fmt(score), 'SCORE', newBest) + stat(wave, 'WAVE', newWave) + stat(kills, 'DEFEATED') + stat('×' + peak, 'BEST STREAK')}</div>
      <p>${dm ? 'One more round?' : (mode === 'coop' ? `P1 ${players[0].tally} · P2 ${players[1].tally} defeated<br>` : '') + `Best ${fmt(r.best)} · Best wave ${r.wave} · ${fmt(r.kills)} defeated over ${fmt(r.runs)} ${r.runs === 1 ? 'shift' : 'shifts'}`}</p>
      <div class="row">${btn('PLAY AGAIN', 'restart', 'primary')}${btn('MAIN MENU', 'title')}</div></div>`;
  }

  toggle(b) {
    const k = b.dataset.toggle; this.options[k] = !this.options[k];
    b.setAttribute('aria-checked', this.options[k]); this.onOption(k);
  }
  range(el) {
    this.options[el.dataset.range] = Number(el.value) / 100;
    el.style.setProperty('--v', el.value + '%'); el.nextElementSibling.textContent = el.value;
    this.onOption(el.dataset.range);
  }

  /* ---------- controller / keyboard navigation ---------- */
  focusables() { return [...this.panel.querySelectorAll('button,input')]; }
  /** Where a controller lands first: the main action, not the back button. */
  focusDefault() { (this.panel.querySelector('.primary, .card, .set input') || this.focusables()[0])?.focus({ preventScroll: true }); }
  nav(dir) {
    document.body.classList.add('nav-ring');
    const list = this.focusables(), cur = document.activeElement;
    if (!list.includes(cur)) { this.focusDefault(); return; }
    if (cur.type === 'range' && (dir === 'left' || dir === 'right')) { cur.value = Number(cur.value) + (dir === 'right' ? 5 : -5); this.range(cur); return; }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2, horizontal = dir === 'left' || dir === 'right', sign = dir === 'right' || dir === 'down' ? 1 : -1;
    let best = null, bd = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect(), dx = r.left + r.width / 2 - ax, dy = r.top + r.height / 2 - ay;
      const ahead = (horizontal ? dx : dy) * sign, across = Math.abs(horizontal ? dy : dx);
      if (ahead < 6 || (horizontal && across > (a.height + r.height) / 2)) continue;
      const d = ahead + across * 2;
      if (d < bd) { bd = d; best = el; }
    }
    if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest' }); }
    else if (!horizontal) this.panel.querySelector('.manual') && (this.panel.scrollTop += sign * 90);
  }
  accept() {
    const cur = document.activeElement;
    if (this.panel.contains(cur) && cur.matches('button')) cur.click();
    else if (!this.panel.contains(cur)) { document.body.classList.add('nav-ring'); this.focusDefault(); }
  }

  /* ---------- HUD ---------- */
  set(key, value) { if (this.cache[key] !== value) { this.cache[key] = value; this.fields[key].textContent = value; return true; } return false; }
  style(key, el, prop, value) { if (this.cache[key] !== value) { this.cache[key] = value; el.style.setProperty(prop, value); } }
  flag(key, el, cls, on) { if (this.cache[key] !== on) { this.cache[key] = on; el.classList.toggle(cls, on); } }

  resetHud(mode) {
    this.cache = {};
    document.body.dataset.mode = mode;
    $('.fire[data-player="0"] i').textContent = mode === 'solo' ? 'AUTO' : 'FIRE';
    $('.stick[data-player="0"][data-kind="move"] b').textContent = mode === 'solo' ? 'MOVE' : 'P1 MOVE';
    $('.weapon[data-player="0"] small').textContent = mode === 'solo' ? 'WEAPON' : 'P1 WEAPON';
    $('#clock').hidden = mode !== 'deathmatch';
  }
  paintHud(sim) {
    const dm = sim.mode === 'deathmatch';
    if (dm) {
      const t = Math.max(0, Math.ceil(sim.dmTime));
      this.set('wave', kills(sim.players[0].kills)); this.set('left', 'FIRST TO 5'); this.set('score', kills(sim.players[1].kills));
      const clock = sim.dmTime > 0 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : 'SUDDEN DEATH';
      if (this.cache.clock !== clock) { this.cache.clock = clock; $('#clock').textContent = clock; }
    } else {
      this.set('wave', 'WAVE ' + String(sim.wave).padStart(2, '0')); this.set('left', sim.left + ' LEFT'); this.set('score', fmt(sim.score));
      const was = this.multWas || 1;
      if (this.set('mult', '×' + sim.mult)) {
        this.flag('hot', this.hud, 'hot', sim.mult >= 8);
        const el = this.fields.mult;
        if (sim.mult > was) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
        this.multWas = sim.mult;
      }
      this.style('streak', $('.streak .bar i'), 'transform', `scaleX(${sim.mult > 1 ? Math.max(0, Math.min(1, sim.multTime / 3.5)).toFixed(2) : 0})`);
    }
    let danger = false;
    for (const p of sim.players) {
      const box = this.hud.querySelector(`.vitals[data-player="${p.id}"]`), w = WEAPONS[p.weapon];
      this.set('hp' + p.id, p.hp > 0 ? p.hp + ' HP' : 'DOWN'); this.set('ammo' + p.id, p.ammo + ' RDS'); this.set('gun' + p.id, w.name.toUpperCase());
      this.set(p.id ? 'gunB' : 'gunA', w.name.toUpperCase());
      this.style('bar' + p.id, box.querySelector('.hp i'), 'transform', `scaleX(${p.hp / 100})`);
      const low = p.hp > 0 && p.hp <= 30;
      danger ||= low;
      this.flag('low' + p.id, box, 'low', low); this.flag('dry' + p.id, box, 'dry', p.ammo < 12);
      this.flag('one' + p.id, this.controls.querySelector(`.weapon[data-player="${p.id}"]`), 'locked', sim.unlocked === 0);
    }
    this.flag('danger', $('#danger'), 'on', danger);
    return danger;
  }

  /** `tone`: '' (headline), 'small' (weapon swaps and other asides) or 'gold' (rewards). */
  toast(text, seconds, tone = '') {
    clearTimeout(this.toastTimer); clearTimeout(this.toastGone);
    const el = this.toastEl;
    el.classList.remove('show');
    if (!text) { el.textContent = ''; return; }
    el.textContent = text; el.className = tone;
    void el.offsetWidth; el.classList.add('show');
    this.toastTimer = setTimeout(() => { el.classList.remove('show'); this.toastGone = setTimeout(() => { el.textContent = ''; }, 260); }, seconds * 1000);
  }

  /** Resume countdown digit; an empty string hides it. */
  count(text) {
    const el = this.countEl;
    if (el.textContent === text && el.hidden === !text) return;
    el.textContent = text; el.hidden = !text;
    if (text) { el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); }
  }

  /* ---------- layout ---------- */
  /** Place arena, HUD and controls. Returns { scale, stickRadius } for the renderer and input. */
  layout({ players, touch, lefty }) {
    const css = getComputedStyle($('#probe')), n = this.native, px = v => parseFloat(v) || 0;
    const l = Math.max(px(css.paddingLeft), n.l), r = Math.max(px(css.paddingRight), n.r), t = Math.max(px(css.paddingTop), n.t), b = Math.max(px(css.paddingBottom), n.b);
    const vw = innerWidth, vh = innerHeight, dpr = devicePixelRatio || 1, sw = vw - l - r, sh = vh - t - b;
    const u = Math.max(.84, Math.min(1.4, Math.min(vw / 800, vh / 400)));
    let s = Math.min(sw / W, sh / H);
    // Four thumbs: give each end room for a stick and a FIRE button, at most 15% off the arena.
    if (players === 2 && touch.some(Boolean) && sw > sh * 1.7) s = Math.max(s * .85, Math.min(s, (sw - 2 * 142 * u) / W));
    const kind = (sw - W * s) / 2 >= 90 ? 'wide' : sh - H * s >= 40 ? 'tall' : 'overlay';
    const strip = 52;
    const w = Math.round(W * s * dpr) / dpr, h = Math.round(H * s * dpr) / dpr, snap = v => Math.round(v * dpr) / dpr;
    const x = snap(l + (sw - w) / 2), y = snap(t + (kind === 'tall' ? Math.min(strip, sh - h) : (sh - h) / 2));
    this.panel.style.setProperty('--z', Math.max(1, Math.min(1.6, vw / 1000, vh / 560)).toFixed(3)); // menus grow on tablets
    const canvas = $('#game'), root = document.documentElement.style, body = document.body;
    canvas.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
    canvas.style.setProperty('--cover', Math.max(vw / w, vh / h).toFixed(4));
    canvas.style.setProperty('--cx', (vw / 2 - x - w / 2).toFixed(1) + 'px'); canvas.style.setProperty('--cy', (vh / 2 - y - h / 2).toFixed(1) + 'px');
    for (const [k, v] of Object.entries({ u, sl: l, sr: r, st: t, sb: b, ax: x, ay: y, aw: w, ah: h, gl: x - l, gr: vw - r - x - w })) root.setProperty('--' + k, k === 'u' ? v : v + 'px');
    body.dataset.layout = kind; body.classList.toggle('duo', players === 2); body.classList.toggle('lefty', lefty && players === 1);
    for (let i = 0; i < 2; i++) body.classList.toggle('touch' + (i + 1), i < players && touch[i]);

    // Resting spots, as centres measured from the outer bottom corner.
    const wide = kind === 'wide', gut = wide ? (x - l) / 2 : 0, homes = [{}, {}], bottom = vh - b;
    const put = (sel, side, cx, cy) => {
      const el = this.controls.querySelector(sel), X = side === 'l' ? l + cx : vw - r - cx, Y = bottom - cy;
      el.style.left = X + 'px'; el.style.top = Y + 'px'; return { x: X, y: Y };
    };
    const P = i => `[data-player="${i}"]`;
    if (players === 1) {
      const mv = lefty ? 'r' : 'l', am = lefty ? 'l' : 'r', cx = Math.max(gut, (wide ? 52 : 74) * u), cy = (wide ? 62 : 76) * u;
      homes[0].move = put(`.stick${P(0)}[data-kind="move"]`, mv, cx, cy);
      homes[0].aim = put(`.stick${P(0)}[data-kind="aim"]`, am, cx, cy);
      if (wide) { put('.fire' + P(0), am, cx, cy + 92 * u); put('.weapon' + P(0), am, cx, cy + 154 * u); }
      else { put('.fire' + P(0), am, cx + 100 * u, 48 * u); put('.weapon' + P(0), am, cx, cy + 84 * u); }
    } else for (let i = 0; i < 2; i++) {
      const side = i ? 'r' : 'l', cx = (wide ? 52 : 66) * u, cy = (wide ? 60 : 70) * u;
      homes[i].move = put(`.stick${P(i)}[data-kind="move"]`, side, cx, cy);
      put('.fire' + P(i), side, cx + 92 * u, cy - 12 * u); put('.weapon' + P(i), side, cx, cy + 78 * u);
    }
    return { scale: Math.round(w * dpr) / W, stickRadius: 46 * u, homes, kind, arena: { x, y, w, h } };
  }
}

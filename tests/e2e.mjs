/* End-to-end check in headless Chromium with real multi-touch (CDP touch events), a fake gamepad
   and the keyboard. Usage: PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node tests/e2e.mjs
   Screenshots go to docs/shots/. PLAYWRIGHT=/path/to/playwright overrides the module location. */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { serve } from './server.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright');
const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '../docs/shots');
mkdirSync(SHOTS, { recursive: true });

const DEVICES = {
  phone: { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625 },
  tablet: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 },
  small: { viewport: { width: 640, height: 360 }, deviceScaleFactor: 2 },
  ipadish: { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2 },
};
const FAKE_PADS = () => {
  const pads = window.__pads = [];
  window.__pad = (i, axes, held = []) => { pads[i] = { id: 'fake', index: i, connected: true, mapping: 'standard', axes, buttons: Array.from({ length: 17 }, (_, b) => ({ pressed: held.includes(b), touched: false, value: held.includes(b) ? 1 : 0 })), vibrationActuator: { playEffect: (t, o) => { (window.__rumbles ||= []).push([t, o]); return Promise.resolve(); } } }; };
  navigator.getGamepads = () => pads;
};

const site = await serve(), browser = await chromium.launch();
const problems = [], results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? '  (' + detail + ')' : ''}`); };

async function open(device, init) {
  const ctx = await browser.newContext({ ...DEVICES[device], hasTouch: true, isMobile: true });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(`${device}: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`${device}: ${e.stack}`));
  page.on('request', r => { if (!r.url().startsWith(site.url) && !r.url().startsWith('data:')) problems.push(`${device}: outside request ${r.url()}`); });
  if (init) await page.addInitScript(init);
  await page.goto(site.url + '/?test=1');
  await page.waitForFunction(() => window.__bastion?.frames > 5);
  const fingers = new Map();
  const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...fingers].map(([id, p]) => ({ id, x: p.x, y: p.y })) });
  return {
    page, ctx,
    snap: () => page.evaluate(() => window.__bastion),
    test: (fn, ...args) => page.evaluate(([f, a]) => window.__bastionTest[f](...a), [fn, args]),
    tap: async sel => { await page.tap(sel); await page.waitForTimeout(120); },
    /** Resume, then sit out the 3-2-1 countdown. */
    resume: async () => { await page.tap('[data-action="resume"]'); await page.waitForTimeout(1600); },
    /** Restart and Main menu on the pause screen take two presses. */
    confirm: async sel => { await page.tap(sel); await page.waitForTimeout(120); await page.tap(sel); await page.waitForTimeout(120); },
    wait: ms => page.waitForTimeout(ms),
    shot: name => page.screenshot({ path: join(SHOTS, `${name}.png`) }),
    down: (id, x, y) => { fingers.set(id, { x, y }); return send('touchStart'); },
    move: (id, x, y) => { fingers.set(id, { x, y }); return send('touchMove'); },
    /** touchEnd lists the points being lifted. */
    up: id => { const p = fingers.get(id); fingers.delete(id); return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id, ...p }] }); },
    center: async sel => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; },
  };
}

/** Controls and HUD boxes that are visible must sit on screen and not overlap one another. */
async function audit(g, label, selectors) {
  const bad = await g.page.evaluate(sels => {
    const boxes = [];
    for (const s of sels) for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect(), st = getComputedStyle(el);
      if (!r.width || !r.height || st.visibility === 'hidden') continue;
      boxes.push({ n: s + (el.dataset.player ? '#' + el.dataset.player : '') + (el.dataset.f ? '.' + el.dataset.f : ''), x: r.left, y: r.top, r: r.right, b: r.bottom, over: el.matches('.ctl') ? el.querySelector('i').getBoundingClientRect().width > r.width - 4 : el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 });
    }
    const out = [];
    boxes.forEach((a, i) => {
      if (a.x < -1 || a.y < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1) out.push(a.n + ' off screen');
      if (a.over) out.push(a.n + ' text overflows');
      for (const b of boxes.slice(i + 1)) if (Math.min(a.r, b.r) - Math.max(a.x, b.x) > 1.5 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 1.5) out.push(a.n + ' overlaps ' + b.n);
    });
    return out;
  }, selectors);
  check(`${label}: nothing overlaps, clips or leaves the screen`, bad.length === 0, bad.join('; '));
}
const HUD = ['.stick', '.ctl', '#pause', '[data-f]', '.hp', '.streak .bar', '#clock'];
const taps = async (g, label) => {
  const small = await g.page.evaluate(() => [...document.querySelectorAll('#panel button, #panel input')].filter(b => { const r = b.getBoundingClientRect(); return r.height < 47 || r.width < 47; }).map(b => b.textContent.trim() || b.dataset.range));
  check(`${label}: tap targets are at least 48dp`, small.length === 0, small.join(', '));
  const fits = await g.page.evaluate(() => { const p = document.querySelector('#panel'); return [p.scrollWidth - p.clientWidth, p.scrollHeight - p.clientHeight]; });
  check(`${label}: ${label.includes('manual') ? 'no sideways scroll' : 'fits without scrolling'}`, fits[0] <= 0 && (label.includes('manual') || fits[1] <= 0), fits.join('x'));
};

async function solo(device, prefix) {
  console.log(`\n${device}: menus and solo`);
  const g = await open(device);
  await g.wait(400);
  check('starts on the title screen', (await g.snap()).state === 'title');
  await taps(g, 'title'); await g.shot(prefix + '01-title');
  await g.tap('[data-action="help"]'); check('field manual opens', (await g.snap()).state === 'help'); await taps(g, 'manual'); await g.shot(prefix + '08-field-manual');
  await g.tap('[data-action="title"]');
  await g.tap('[data-action="solo"]'); check('room select opens', (await g.snap()).state === 'room'); await taps(g, 'room select'); await g.shot(prefix + '02-rooms');
  await g.tap('[data-action="room0"]');
  let s = await g.snap();
  check('solo run starts with touch controls', s.state === 'playing' && s.mode === 'solo' && s.scheme[0] === 'touch', `${s.layout.kind}, scale ${s.layout.scale.toFixed(3)}`);
  await audit(g, 'solo HUD', HUD);

  const { width: W, height: H } = DEVICES[device].viewport;
  const from = s.players[0];
  await g.down(1, W * .12, H * .75); await g.move(1, W * .12 + 60, H * .75); await g.wait(400);
  s = await g.snap();
  check('left stick moves the player right', s.players[0].x > from.x + 25 && Math.abs(s.players[0].y - from.y) < 3, `${from.x} -> ${s.players[0].x.toFixed(0)}`);
  const ammo = s.players[0].ammo, x1 = s.players[0].x;
  await g.down(2, W * .85, H * .75); await g.move(2, W * .85, H * .75 - 60); await g.move(1, W * .12 - 60, H * .75); await g.wait(700);
  s = await g.snap();
  check('right stick fires upward while the left thumb moves left', s.players[0].ammo < ammo && s.players[0].x < x1 && Math.abs(s.players[0].face + Math.PI / 2) < .1, `ammo ${ammo} -> ${s.players[0].ammo}, face ${s.players[0].face.toFixed(2)}`);
  await g.up(1); await g.wait(100);
  const x2 = (await g.snap()).players[0].x; await g.wait(250); s = await g.snap();
  check('lifting one thumb stops movement only', Math.abs(s.players[0].x - x2) < .01 && (await g.page.locator('.stick.on').count()) === 1);
  await g.up(2);

  const auto = await g.center('.fire[data-player="0"]');
  await g.down(3, auto.x, auto.y);
  for (let i = 0; i < 40 && (await g.snap()).kills < 6; i++) { await g.wait(300); await g.test('heal'); }
  s = await g.snap();
  check('AUTO kills enemies and builds score, streak and unlocks', s.kills >= 6 && s.score > 0 && s.unlocked >= 1, `kills ${s.kills}, score ${s.score}, x${s.mult}, tier ${s.unlocked}`);
  await g.up(3);
  const before = s.players[0].weapon;
  const plate = await g.center('.weapon[data-player="0"]');
  await g.down(4, plate.x, plate.y); await g.up(4); await g.wait(80);
  check('weapon plate cycles the weapon', (await g.snap()).players[0].weapon !== before);

  // A busy wave for the screenshot, with both thumbs down.
  await g.test('streak', 33); await g.test('wave', 7); await g.test('crowd', 26);
  await g.down(1, W * .11, H * .74); await g.move(1, W * .11 + 26, H * .74 - 22);
  await g.down(2, W * .87, H * .74); await g.move(2, W * .87 + 34, H * .74 - 24);
  await g.wait(1500); await g.test('heal'); await g.wait(500); await g.shot(prefix + '03-solo');
  await audit(g, 'mid-wave HUD', HUD.slice(2)); // floating sticks may land anywhere

  await g.page.tap('#pause'); await g.wait(150);
  s = await g.snap(); const t = s.time; await g.wait(300);
  check('pause freezes the run and drops the sticks', s.state === 'paused' && (await g.snap()).time === t && (await g.page.locator('.stick.on').count()) === 0);
  await g.up(1); await g.up(2);
  await taps(g, 'pause'); await g.shot(prefix + '05-paused');
  await g.tap('[data-action="settings"]'); await taps(g, 'settings'); await g.shot(prefix + '06-settings');
  await g.tap('[data-toggle="lefty"]'); await g.tap('[data-toggle="shake"]');
  s = await g.snap(); check('settings persist', s.options.lefty && !s.options.shake && await g.page.evaluate(() => JSON.parse(localStorage['bastion:options']).lefty === true));
  await g.tap('[data-action="settingsdone"]'); check('settings return to the pause menu', (await g.snap()).state === 'paused');
  await g.page.tap('[data-action="resume"]'); await g.wait(250);
  let c = await g.snap(); const frozen = c.time; await g.wait(300); c = await g.snap();
  check('resume counts down before the run thaws', c.state === 'playing' && c.time === frozen && (await g.page.locator('#count').isVisible()));
  await g.wait(1300); check('the countdown ends and time runs again', (await g.snap()).time > frozen && !(await g.page.locator('#count').isVisible()));
  await g.test('heal');
  const p0 = (await g.snap()).players[0];
  await audit(g, 'left-handed HUD', HUD); await g.shot(prefix + '07-left-handed');
  await g.down(1, W * .85, H * .75); await g.move(1, W * .85, H * .75 + 50); await g.wait(400);
  s = await g.snap(); check('left-handed layout moves with the right thumb', Math.abs(s.players[0].y - p0.y) > 15 || s.players[0].y > 370, `${p0.y.toFixed(0)} -> ${s.players[0].y.toFixed(0)}`); await g.up(1);

  check('back pauses, resumes, then walks out to the title', JSON.stringify(await g.page.evaluate(() => {
    const steps = [], b = () => steps.push([window.__bastionBack(), window.__bastion.state]);
    b(); b(); b(); document.querySelector('[data-action="settings"]').click(); b(); return steps;
  })) === JSON.stringify([[true, 'paused'], [true, 'playing'], [true, 'paused'], [true, 'paused']]));
  await g.resume();
  await g.page.evaluate(() => window.__bastionLifecycle('pause')); await g.wait(150);
  s = await g.snap(); check('backgrounding pauses the game and suspends audio', s.state === 'paused' && s.audio.state === 'suspended', s.audio.state);
  await g.page.evaluate(() => window.__bastionLifecycle('resume')); await g.wait(200);
  s = await g.snap(); check('returning leaves the pause menu up', s.state === 'paused' && s.audio.state === 'running');
  await g.resume();
  await g.test('hurt', 0, 75); await g.wait(400); await g.shot(prefix + '09-low-health');
  await g.test('hurt', 0, 100); await g.wait(80);
  check('the panel ignores taps right after death', (await g.snap()).state === 'over');
  await g.page.evaluate(() => document.querySelector('[data-action="restart"]').click()); check('accidental tap is ignored', (await g.snap()).state === 'over');
  await g.wait(1100); await taps(g, 'game over'); await g.shot(prefix + '10-game-over');
  s = await g.snap(); check('records are kept', s.records.best >= s.score && s.records.runs === 1 && await g.page.evaluate(() => JSON.parse(localStorage['bastion:records']).runs === 1), JSON.stringify(s.records));
  await g.tap('[data-action="restart"]'); s = await g.snap(); check('play again restarts', s.state === 'playing' && s.wave === 1 && s.score === 0);
  check('back on the title asks to exit', await g.page.evaluate(() => { window.__bastionBack(); const b = document.querySelector('[data-action="title"]'); b.click(); const armed = window.__bastion.state === 'paused'; b.click(); return armed && window.__bastionBack() === false; }));
  await g.page.reload(); await g.page.waitForFunction(() => window.__bastion?.frames > 2);
  s = await g.snap(); check('records and options survive a reload', s.records.runs === 1 && s.options.lefty);
  await g.ctx.close();
}

async function duo(device, prefix) {
  console.log(`\n${device}: two players`);
  const g = await open(device), { width: W, height: H } = DEVICES[device].viewport;
  await g.tap('[data-action="coop"]'); await g.tap('[data-action="room1"]'); await g.wait(100);
  let s = await g.snap(); const a = s.players;
  check('co-op starts with two defenders', s.players.length === 2 && s.mode === 'coop', s.layout.kind);
  await audit(g, 'co-op HUD', HUD);
  const f1 = await g.center('.fire[data-player="0"]'), f2 = await g.center('.fire[data-player="1"]');
  const m1 = await g.center('.stick[data-player="0"][data-kind="move"]'), m2 = await g.center('.stick[data-player="1"]');
  await g.down(1, m1.x, m1.y); await g.down(2, f1.x, f1.y); await g.down(3, m2.x, m2.y); await g.down(4, f2.x, f2.y);
  await g.move(1, m1.x - 40, m1.y); await g.move(3, m2.x + 40, m2.y); await g.wait(900);
  s = await g.snap();
  check('four thumbs at once: both move and both fire', s.players[0].x < a[0].x - 40 && s.players[1].x > a[1].x + 40 && s.players[0].ammo < 48 && s.players[1].ammo < 48, s.players.map(p => `x${p.x.toFixed(0)} a${p.ammo}`).join(' / '));
  await g.move(1, m1.x + 20, m1.y - 20); await g.move(3, m2.x - 20, m2.y + 10);
  await g.test('streak', 9); await g.test('wave', 5); await g.test('crowd', 18); await g.wait(1300); await g.test('heal'); await g.wait(200);
  await g.shot(prefix + '04-coop');
  await g.test('hurt', 1, 100); await g.wait(200);
  s = await g.snap(); check('one down keeps the run alive', s.players[1].hp === 0 && s.state === 'playing');
  for (const i of [1, 2, 3, 4]) await g.up(i);
  await g.page.tap('#pause'); await g.wait(100); await g.confirm('[data-action="title"]');

  await g.tap('[data-action="deathmatch"]'); await g.tap('[data-action="room2"]'); await g.wait(500);
  s = await g.snap(); check('deathmatch starts', s.mode === 'deathmatch' && s.enemies.length === 0 && s.players.every(p => p.weapon === 1));
  await audit(g, 'deathmatch HUD', HUD); await g.shot(prefix + '11-deathmatch');
  await g.page.tap('#pause'); await g.wait(100); await g.confirm('[data-action="title"]'); await g.tap('[data-action="deathmatch"]'); await g.tap('[data-action="room0"]');
  const f = await g.center('.fire[data-player="0"]');
  await g.down(1, f.x, f.y);
  for (let i = 0; i < 60; i++) { await g.wait(250); s = await g.snap(); if (s.players[0].kills) break; }
  await g.test('clock', .2); await g.wait(400); s = await g.snap();
  await g.up(1); await g.wait(1100); await g.shot(prefix + '14-deathmatch-over');
  check('P1 scores on P2 and wins when the clock runs out', s.state === 'over' && s.players[0].kills >= 1, s.players.map(p => p.kills).join('-'));
  await g.ctx.close();
}

async function devices() {
  console.log('\nphone: gamepad and keyboard');
  let g = await open('phone', FAKE_PADS);
  const press = async (i, b) => { await g.page.evaluate(([i, b]) => window.__pad(i, [0, 0, 0, 0], [b]), [i, b]); await g.wait(80); await g.page.evaluate(i => window.__pad(i, [0, 0, 0, 0]), i); await g.wait(80); };
  await press(0, 13); await press(0, 12); await press(0, 13); await g.shot('12-controller-focus');
  await press(0, 12); await press(0, 0); let s = await g.snap(); check('D-pad and A reach room select', s.state === 'room' && s.mode === 'solo', s.state + ' ' + s.mode);
  await press(0, 1); check('B goes back', (await g.snap()).state === 'title');
  await press(0, 0); await press(0, 0);
  s = await g.snap(); check('A starts the run and touch controls hide', s.state === 'playing' && s.scheme[0] === 'pad' && !(await g.page.locator('.stick').first().isVisible()));
  const x = s.players[0].x, ammo = s.players[0].ammo;
  await g.page.evaluate(() => window.__pad(0, [-1, 0, 0, -1])); await g.wait(600);
  s = await g.snap(); check('left stick moves, right stick fires', s.players[0].x < x - 30 && s.players[0].ammo < ammo && Math.abs(s.players[0].face + Math.PI / 2) < .1);
  await audit(g, 'controller HUD', HUD); await g.shot('13-controller-play');
  await press(0, 9); check('Start pauses', (await g.snap()).state === 'paused'); await press(0, 9); check('Start resumes', (await g.snap()).state === 'playing');
  await g.page.touchscreen.tap(120, 300); await g.wait(60); check('touching the screen brings touch controls back', (await g.snap()).scheme[0] === 'touch');
  await g.page.evaluate(() => { window.__pad(0, [0, 0, 1, 0]); }); await g.wait(60);
  await g.page.evaluate(() => { window.__pads.length = 0; dispatchEvent(new Event('gamepaddisconnected')); }); await g.wait(60);
  check('losing the controller pauses', (await g.snap()).state === 'paused');
  await g.ctx.close();

  g = await open('phone');
  await g.page.keyboard.press('Digit1'); await g.page.keyboard.press('Digit3'); s = await g.snap();
  check('number keys start a run', s.state === 'playing' && s.room === 'Switchback');
  const y = s.players[0].y; await g.page.keyboard.down('KeyW'); await g.page.keyboard.down('Space'); await g.wait(400); await g.page.keyboard.up('KeyW'); await g.page.keyboard.up('Space');
  s = await g.snap(); check('WASD + Space work', s.players[0].y < y && s.players[0].ammo < 48 && s.scheme[0] === 'keys');
  const box = s.layout.arena; await g.page.mouse.move(box.x + box.w * .9, box.y + box.h * .4); await g.page.mouse.down(); await g.wait(500); await g.page.mouse.up();
  const n = await g.snap(); check('mouse aims and fires', n.players[0].ammo < s.players[0].ammo && Math.abs(n.players[0].face) < .8, `face ${n.players[0].face.toFixed(2)}`);
  await g.page.keyboard.press('Escape'); check('Esc pauses', (await g.snap()).state === 'paused'); await g.page.keyboard.press('Escape'); check('Esc resumes', (await g.snap()).state === 'playing');
  await g.ctx.close();
}

async function extras() {
  console.log('\nother shapes');
  for (const [device, name] of [['small', 'small-phone'], ['ipadish', 'tablet-4x3']]) {
    const g = await open(device); await taps(g, name + ' title');
    await g.tap('[data-action="solo"]'); await taps(g, name + ' rooms'); await g.tap('[data-action="room1"]'); await g.test('streak', 40); await g.test('wave', 9); await g.test('crowd', 20); await g.wait(1200);
    await audit(g, name + ' solo', HUD); await g.shot(`20-${name}-solo`);
    await g.page.tap('#pause'); await g.wait(100); await taps(g, name + ' pause'); await g.tap('[data-action="settings"]'); await taps(g, name + ' settings');
    await g.tap('[data-action="settingsdone"]'); await g.confirm('[data-action="title"]'); await g.tap('[data-action="deathmatch"]'); await g.tap('[data-action="room0"]'); await g.wait(200); await audit(g, name + ' duo', HUD); await g.shot(`21-${name}-duo`);
    await g.ctx.close();
  }
  // A 32dp cutout on the left, reported by the native shell.
  const g = await open('phone'); await g.page.evaluate(() => window.__bastionInsets(38, 0, 0, 0));
  await g.tap('[data-action="solo"]'); await g.tap('[data-action="room0"]'); await g.wait(200); await audit(g, 'cutout solo', HUD); await g.shot('22-cutout');
  check('HUD clears the cutout', await g.page.evaluate(() => [...document.querySelectorAll('#hud .left, .stick[data-kind="move"], #game')].every(e => { const r = e.getBoundingClientRect(); return !r.width || r.left >= 38; })));

  // Frame cost with a full arena. Software rendering here, so script time is what matters.
  await g.test('crowd', 120);
  const cost = await g.page.evaluate(async () => { let n = 0; const f0 = window.__bastion.frames, t0 = performance.now(); while (performance.now() - t0 < 3000) { if (++n % 10 === 0) window.__bastionTest.heal(); await new Promise(requestAnimationFrame); } return (window.__bastion.frames - f0) / 3; });
  console.log(`      120 enemies: ${cost.toFixed(0)} fps in headless software rendering`);
  await g.ctx.close();
}

async function regressions() {
  console.log('\ndevice handoffs, haptics, danger and controller slots');
  const g = await open('phone', FAKE_PADS);
  const press = async (i, b) => { await g.page.evaluate(([i, b]) => window.__pad(i, [0, 0, 0, 0], [b]), [i, b]); await g.wait(80); await g.page.evaluate(i => window.__pad(i, [0, 0, 0, 0]), i); await g.wait(80); };
  await press(0, 13); // navigate with a controller, then switch to tapping the screen
  await g.tap('[data-action="solo"]'); await g.wait(80);
  check('tapping Solo after pad menu nav refreshes the touch room hint', (await g.snap()).scheme[0] === 'touch' && (await g.page.locator('#panel .hint').textContent()).startsWith('Left thumb'));
  await g.page.evaluate(() => window.__pad(0, [0, -1, 0, 0])); await g.wait(80);
  await g.page.evaluate(() => window.__pad(0, [0, 0, 0, 0])); await g.wait(80);
  check('room hint follows a controller stick used on room select', (await g.page.locator('#panel .hint').textContent()).startsWith('Left stick'));
  await g.tap('[data-action="room0"]'); await g.wait(100);
  check('tapping a room starts with visible touch controls', (await g.snap()).scheme[0] === 'touch' && await g.page.locator('.stick').first().isVisible());

  await g.page.tap('#pause'); await g.wait(80);
  await g.page.evaluate(() => { const b = document.querySelector('[data-action="title"]'); b.click(); b.click(); }); await g.wait(100);
  await g.page.evaluate(() => window.__pad(0, [0, 0, 1, 0])); await g.wait(80);
  await g.page.evaluate(() => window.__pad(0, [0, 0, 0, 0])); await g.wait(80);
  await g.page.keyboard.press('Digit1'); await g.wait(60); await g.page.keyboard.press('Digit2'); await g.wait(100);
  let s = await g.snap();
  check('keyboard menu keys after pad nav start with keys scheme', s.state === 'playing' && s.scheme[0] === 'keys', `${s.state} ${s.scheme}`);

  await g.page.evaluate(() => { window.__rumbles = []; window.__bastionTest.hurt(0, 10); }); await g.wait(200);
  check('controller rumbles on hurt with haptics on', (await g.page.evaluate(() => window.__rumbles.length)) >= 1);
  await g.page.keyboard.press('Escape'); await g.wait(80);
  await g.tap('[data-action="settings"]'); await g.tap('[data-toggle="haptics"]'); await g.tap('[data-action="settingsdone"]');
  await g.tap('[data-action="resume"]'); await g.wait(1700);
  await g.page.evaluate(() => { window.__rumbles = []; window.__bastionTest.hurt(0, 10); }); await g.wait(200);
  check('haptics off stops controller rumble', (await g.page.evaluate(() => window.__rumbles.length)) === 0);

  await g.test('heal'); await g.test('hurt', 0, 80); await g.wait(250);
  check('low-health danger shows', await g.page.evaluate(() => document.querySelector('#danger').classList.contains('on')));
  await g.page.tap('#pause'); await g.wait(100);
  check('low-health danger hides on pause', !(await pageClass(g)));
  await g.resume();
  check('low-health danger returns after resume', (await g.snap()).players[0].hp <= 30 && await pageClass(g));

  await g.page.tap('#pause'); await g.wait(80);
  await g.page.evaluate(() => { const b = document.querySelector('[data-action="title"]'); b.click(); b.click(); }); await g.wait(100);
  await g.tap('[data-action="coop"]'); await g.tap('[data-action="room0"]'); await g.wait(100);
  await g.page.evaluate(() => { window.__pad(0, [1, 0, 0, 0]); window.__pad(1, [-1, 0, 0, 0]); }); await g.wait(100);
  await g.page.evaluate(() => { window.__pad(0, [0, 0, 0, 0]); window.__pad(1, [0, 0, 0, 0]); });
  check('two controllers drive co-op schemes', (await g.snap()).scheme.join() === 'pad,pad');
  await g.page.evaluate(() => { window.__pad(2, [0, 0, 0, 0]); window.__pads[2] = null; dispatchEvent(new Event('gamepaddisconnected')); }); await g.wait(80);
  check('unassigned controller disconnect does not pause co-op', (await g.snap()).state === 'playing');
  await g.page.evaluate(() => { window.__pads[0] = null; dispatchEvent(new Event('gamepaddisconnected')); }); await g.wait(80);
  check('P1 controller disconnect pauses co-op', (await g.snap()).state === 'paused');
  await g.resume();
  const before = (await g.snap()).players;
  await g.page.evaluate(() => window.__pad(1, [1, 0, 0, 0])); await g.wait(400);
  await g.page.evaluate(() => window.__pad(1, [0, 0, 0, 0]));
  s = await g.snap();
  check('remaining controller keeps P2 slot and steers P2 only', s.players[1].x > before[1].x + 20 && Math.abs(s.players[0].x - before[0].x) < 5 && s.scheme[1] === 'pad', `P1 ${before[0].x.toFixed(0)}->${s.players[0].x.toFixed(0)}, P2 ${before[1].x.toFixed(0)}->${s.players[1].x.toFixed(0)}`);

  // iOS Control Center / app switcher: __bastionLifecycle('pause') while the page stays visible.
  await g.page.evaluate(() => {
    const ctx = document.querySelector('#game').getContext('2d'), drawImage = ctx.drawImage.bind(ctx);
    window.__arenaDraws = 0;
    ctx.drawImage = (...a) => { if (a.length === 3) window.__arenaDraws++; return drawImage(...a); }; // 3 args = the floor, once per draw
    window.__bastionLifecycle('pause');
  });
  await g.wait(150);
  const heldDraws = await g.page.evaluate(() => window.__arenaDraws), f0 = (await g.snap()).frames;
  await g.wait(250);
  s = await g.snap();
  check('shell pause stops redrawing the arena while rAF keeps running', s.state === 'paused' && s.frames > f0 && (await g.page.evaluate(() => window.__arenaDraws)) === heldDraws);
  await g.page.evaluate(() => window.__bastionInsets(0, 0, 0, 0)); await g.wait(100);
  const insetDraws = await g.page.evaluate(() => window.__arenaDraws);
  await g.page.evaluate(() => window.__bastionLifecycle('resume')); await g.wait(150);
  const back = await g.page.evaluate(() => ({ draws: window.__arenaDraws, px: [...document.querySelector('#game').getContext('2d').getImageData(0, 0, 1, 1).data] }));
  check('insets while shell-paused and resume each redraw a full pause screen', s.state === 'paused' && insetDraws > heldDraws && back.draws > insetDraws && back.px[0] + back.px[1] + back.px[2] > 0);
  await g.ctx.close();
}
function pageClass(g) { return g.page.evaluate(() => document.querySelector('#danger').classList.contains('on')); }

try {
  await solo('phone', ''); await duo('phone', ''); await devices(); await regressions(); await solo('tablet', 'tablet-'); await duo('tablet', 'tablet-'); await extras();
} finally { await browser.close(); site.close(); }
check('no console errors, page errors or outside requests', problems.length === 0, [...new Set(problems)].join(' | '));
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
assert.ok(results.every(Boolean));

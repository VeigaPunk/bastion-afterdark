/* Headless simulation tests: node --test tests/*.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, makeInput } from '../app/src/main/assets/game/js/sim.js';
import { botInput } from '../app/src/main/assets/game/js/bot.js';
import { ROOMS, WEAPONS, STEP, W, H } from '../app/src/main/assets/game/js/data.js';

function check(sim) {
  const inside = (o, what) => assert.ok(Number.isFinite(o.x) && Number.isFinite(o.y) && o.x >= 0 && o.x <= W && o.y >= 0 && o.y <= H, `${what} out of the arena: ${o.x},${o.y}`);
  for (const p of sim.players) {
    inside(p, 'player');
    assert.ok(!sim.blocked(p.x, p.y, 6.99), 'player inside cover');
    assert.ok(p.hp >= 0 && p.hp <= 100 && p.ammo >= 0 && p.ammo <= 160 && Number.isInteger(p.ammo), `hp ${p.hp} ammo ${p.ammo}`);
    assert.ok(p.weapon <= sim.unlocked);
  }
  for (const e of sim.enemies) { inside(e, e.type); if (e.dead) continue; /* killed by a drum late in the step; swept next step, as in the original */ assert.ok(e.hp > 0); assert.ok(!sim.blocked(e.x, e.y, 6.99), e.type + ' inside cover'); }
  for (const b of sim.bullets) inside(b, 'bullet');
  for (const c of sim.crates) inside(c, 'crate');
  assert.ok(sim.enemies.length <= 120 && sim.particles.length <= 350 && sim.stains.length <= 100);
  assert.ok(sim.mult >= 1 && sim.mult <= 99 && Number.isSafeInteger(sim.score));
}

/** Plays one bot run. `immortal` tops health up so late waves get exercised. */
function run(mode, room, seconds, { immortal = false, untilWave = Infinity } = {}) {
  const sim = new Sim(), inputs = [makeInput(), makeInput()], seen = {};
  sim.start(mode, room);
  let lastScore = 0, lastWave = sim.wave;
  for (let i = 0; i < seconds * 60 && !sim.over && sim.wave < untilWave; i++) {
    for (const p of sim.players) { botInput(sim, p.id, inputs[p.id]); if (immortal) p.hp = 100; }
    sim.update(STEP, inputs);
    check(sim);
    assert.ok(sim.score >= lastScore, 'score never drops'); lastScore = sim.score;
    assert.ok(sim.wave === lastWave || sim.wave === lastWave + 1, 'waves advance one at a time'); lastWave = sim.wave;
    for (const e of sim.events) seen[e.t] = (seen[e.t] || 0) + 1;
    sim.events.length = 0;
  }
  return { sim, seen };
}

for (const mode of ['solo', 'coop']) ROOMS.forEach((room, r) => test(`${mode}: a bot clears waves in ${room.name}`, () => {
  const { sim, seen } = run(mode, r, 240);
  console.log(`    honest bot: wave ${sim.wave}, score ${sim.score}, ${sim.kills} defeated, tier ${sim.unlocked}, ${sim.time.toFixed(0)}s, over ${sim.over}`);
  assert.ok(sim.wave >= 3, `only reached wave ${sim.wave}`);
  assert.ok(sim.score > 1000 && sim.unlocked >= 1 && seen.unlock >= 1);
  if (sim.over) assert.ok(sim.players.every(p => p.hp <= 0) && seen.over === 1);
}));

test('late waves: every enemy type appears, all weapons unlock, the alive cap holds', () => {
  const { sim, seen } = run('solo', 0, 1500, { immortal: true, untilWave: 14 });
  console.log(`    wave ${sim.wave}, score ${sim.score}, peak x${sim.peak}, most alive ${sim.maxEnemies}`);
  assert.equal(sim.wave, 14);
  assert.equal(sim.unlocked, WEAPONS.length - 1);
  assert.ok(seen.explode > 0 && seen.pickup > 0);
});

ROOMS.forEach((room, r) => test(`deathmatch ends in ${room.name}`, () => {
  const { sim } = run('deathmatch', r, 600);
  console.log(`    P${sim.winner + 1} wins ${sim.players.map(p => p.kills).join('-')} after ${sim.time.toFixed(0)}s`);
  assert.ok(sim.over && sim.winner >= 0);
  assert.ok(sim.players[sim.winner].kills > sim.players[1 - sim.winner].kills);
}));

test('deathmatch: a tied clock goes to sudden death, then the next kill wins', () => {
  const sim = new Sim(), inputs = [makeInput(), makeInput()];
  sim.start('deathmatch', 0);
  for (let i = 0; i < 181 * 60; i++) sim.update(STEP, inputs);
  assert.ok(!sim.over && sim.dmTime < 0);
  assert.ok(sim.events.some(e => e.t === 'toast' && /SUDDEN DEATH/.test(e.a)));
  sim.players[1].invuln = 0; sim.hurt(sim.players[1], 100, 0);
  assert.ok(sim.over && sim.winner === 0);
});

test('co-op: a fallen partner returns with 65 health on wave clear', () => {
  const sim = new Sim(), inputs = [makeInput(), makeInput()];
  sim.start('coop', 0);
  sim.players[1].invuln = 0; sim.hurt(sim.players[1], 100);
  assert.equal(sim.players[1].hp, 0);
  sim.queue.length = 0;
  for (let i = 0; i < 160; i++) sim.update(STEP, inputs);
  assert.equal(sim.wave, 2); assert.equal(sim.players[1].hp, 65); assert.ok(!sim.over);
});

test('wave sizes, reserve refill, drums that hurt defenders, fuse chains', () => {
  const sim = new Sim(), inputs = [makeInput(), makeInput()], sizes = [];
  sim.start('solo', 2);
  for (let w = 1; w <= 30; w++) { sizes.push(sim.queue.length); sim.nextWave(); }
  assert.deepEqual(sizes.slice(0, 6), [8, 12, 16, 21, 27, 33]); assert.equal(Math.max(...sizes), 160);
  sim.start('solo', 2); sim.queue.length = 0;
  const p = sim.players[0];
  p.ammo = 0;
  for (let i = 0; i < 70; i++) sim.update(STEP, inputs);
  assert.equal(p.ammo, 1);
  p.x = 140; p.y = 170; p.invuln = 0; p.hp = 100;
  sim.barrels[0].fuse = .05; sim.barrels[0].owner = -1;
  const hp = p.hp;
  for (let i = 0; i < 40; i++) sim.update(STEP, inputs);
  assert.ok(p.hp < hp, 'nearby drum hurts'); assert.equal(sim.barrels.length, 2, 'chain consumed the left cluster only');
});

test('throughput: 120 live enemies step far inside a 60 fps budget', () => {
  const sim = new Sim(), inputs = [makeInput(), makeInput()];
  sim.start('solo', 0); sim.wave = 30; sim.queue.length = 0;
  while (sim.enemies.length < 120) sim.spawn('husk');
  for (const e of sim.enemies) e.hp = 1e9;
  const t0 = performance.now();
  for (let i = 0; i < 1200; i++) { sim.players[0].hp = 100; botInput(sim, 0, inputs[0]); sim.update(STEP, inputs); sim.events.length = 0; }
  const ms = (performance.now() - t0) / 1200;
  console.log(`    ${ms.toFixed(3)} ms per step`);
  assert.ok(ms < 4);
});

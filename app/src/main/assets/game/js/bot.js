/* A simple defender AI. It plays the attract demo behind the title screen and drives the headless tests. */
import { W, H, MAX_AMMO, MAX_HP } from './data.js';

function lineOfFire(sim, a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 12);
  for (let i = 1; i < n; i++) if (sim.blocked(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n, 2)) return false;
  return true;
}

export function botInput(sim, id, out) {
  const p = sim.players[id];
  out.mx = out.my = 0; out.fire = out.aim = false; out.auto = false;
  if (p.hp <= 0) return out;
  const dm = sim.mode === 'deathmatch', foe = sim.threat(p);
  let ax = 0, ay = 0;
  // Repulsion from close enemies, walls, live fuses and incoming fire.
  const push = (x, y, range, power) => {
    const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy) || 1;
    if (d < range) { const k = power * (1 - d / range); ax += dx / d * k; ay += dy / d * k; }
  };
  for (const e of sim.enemies) push(e.x, e.y, e.type === 'brute' ? 120 : 95, 2.2);
  for (const b of sim.bullets) if (b.owner !== id) push(b.x + b.vx * .15, b.y + b.vy * .15, 45, 2);
  for (const b of sim.barrels) push(b.x, b.y, b.fuse >= 0 ? 80 : 30, b.fuse >= 0 ? 4 : .8);
  push(0, p.y, 70, 2.4); push(W, p.y, 70, 2.4); push(p.x, 0, 70, 2.4); push(p.x, H, 70, 2.4);
  // Drift toward supplies, else circle the room.
  let goal = null, gd = Infinity;
  for (const c of sim.crates) {
    if (c.kind === 'health' ? p.hp >= MAX_HP : p.ammo >= MAX_AMMO) continue; // a full player leaves crates be
    const d = Math.hypot(c.x - p.x, c.y - p.y) * (c.kind === 'health' ? (p.hp < 70 ? .5 : 3) : p.ammo < 60 ? .7 : 1.6);
    if (d < gd) { gd = d; goal = c; }
  }
  const t = sim.time * .45 + id * Math.PI;
  const gx = goal && gd < 420 ? goal.x : W / 2 + Math.cos(t) * 170, gy = goal && gd < 420 ? goal.y : H / 2 + Math.sin(t) * 95;
  const g = Math.hypot(gx - p.x, gy - p.y) || 1;
  ax += (gx - p.x) / g * .8; ay += (gy - p.y) / g * .8;
  if (foe && !dm && !lineOfFire(sim, p, foe)) { const d = Math.hypot(foe.x - p.x, foe.y - p.y) || 1; ax += (foe.x - p.x) / d * 1.6; ay += (foe.y - p.y) / d * 1.6; }
  if (dm && foe) { const d = Math.hypot(foe.x - p.x, foe.y - p.y) || 1, s = d > 130 ? 1 : -.4; ax += (foe.x - p.x) / d * s - (foe.y - p.y) / d * Math.sin(sim.time * 1.3 + id); ay += (foe.y - p.y) / d * s + (foe.x - p.x) / d * Math.sin(sim.time * 1.3 + id); }
  // Slide around cover when the straight path is blocked.
  const len = Math.hypot(ax, ay) || 1;
  let a = Math.atan2(ay / len, ax / len);
  for (const turn of [0, .7, -.7, 1.4, -1.4, 2.2, -2.2]) if (!sim.blocked(p.x + Math.cos(a + turn) * 16, p.y + Math.sin(a + turn) * 16, 8)) { a += turn; break; }
  out.mx = Math.cos(a); out.my = Math.sin(a);
  out.auto = !!foe && (dm || Math.hypot(foe.x - p.x, foe.y - p.y) < 300);
  return out;
}

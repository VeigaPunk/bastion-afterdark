/* Bastion Afterdark: tuning tables. Numbers match the original browser game. */
export const W = 640, H = 400;
export const STEP = 1 / 60;
export const MAX_AMMO = 160, MAX_HP = 100, MAX_ALIVE = 120;
export const STREAK_TIME = 3.5;

export const ROOMS = [
  { name: 'Freight Yard', tag: 'Open lanes. Room to breathe.', color: '#26372b',
    obstacles: [{ x: 200, y: 140, w: 60, h: 40 }, { x: 380, y: 220, w: 60, h: 40 }],
    barrels: [{ x: 150, y: 300 }, { x: 500, y: 110 }, { x: 176, y: 300 }],
    spawn: [{ x: 320, y: 200 }, { x: 220, y: 200 }] },
  { name: 'The Foundry', tag: 'Four pillars. Hold the corners.', color: '#342f28',
    obstacles: [{ x: 140, y: 110, w: 36, h: 36 }, { x: 464, y: 110, w: 36, h: 36 }, { x: 140, y: 254, w: 36, h: 36 }, { x: 464, y: 254, w: 36, h: 36 }],
    barrels: [{ x: 320, y: 110 }, { x: 320, y: 300 }, { x: 346, y: 300 }],
    spawn: [{ x: 320, y: 200 }, { x: 320, y: 300 }] },
  { name: 'Switchback', tag: 'Tight routes. Chain the fuel.', color: '#233334',
    obstacles: [{ x: 156, y: 96, w: 100, h: 28 }, { x: 384, y: 96, w: 100, h: 28 }, { x: 268, y: 190, w: 104, h: 28 }, { x: 156, y: 284, w: 100, h: 28 }, { x: 384, y: 284, w: 100, h: 28 }],
    barrels: [{ x: 116, y: 206 }, { x: 140, y: 206 }, { x: 164, y: 206 }, { x: 508, y: 206 }, { x: 532, y: 206 }],
    spawn: [{ x: 320, y: 150 }, { x: 320, y: 260 }] },
];

/* `unlock` is the peak multiplier that opens the weapon. */
export const WEAPONS = [
  { name: 'Sidearm', delay: .30, damage: 1, speed: 450, shots: 1, spread: 0, cost: 1, unlock: 1, blast: 0, pierce: 0 },
  { name: 'Scattergun', delay: .55, damage: 1, speed: 390, shots: 5, spread: .105, cost: 2, unlock: 4, blast: 0, pierce: 0 },
  { name: 'Needler', delay: .105, damage: .8, speed: 500, shots: 1, spread: .025, cost: 1, unlock: 8, blast: 0, pierce: 0 },
  { name: 'Grenadier', delay: .8, damage: 7, speed: 235, shots: 1, spread: 0, cost: 3, unlock: 14, blast: 60, pierce: 0 },
  { name: 'Lance', delay: .44, damage: 4, speed: 660, shots: 1, spread: 0, cost: 2, unlock: 22, blast: 0, pierce: 5 },
  { name: 'Siegebreaker', delay: .85, damage: 11, speed: 300, shots: 1, spread: 0, cost: 4, unlock: 32, blast: 83, pierce: 0 },
];

export const FOES = {
  husk: { hp: 2, maxHp: 5, pace: 1, r: 7, reach: 14, touch: 10, worth: 1 },
  runner: { hp: 1.4, maxHp: 5, pace: 1.65, r: 7, reach: 14, touch: 10, worth: 1 },
  ember: { hp: 5, maxHp: 5, pace: .8, r: 7, reach: 14, touch: 10, worth: 2 },
  brute: { hp: 14, maxHp: 14, pace: .68, r: 10, reach: 18, touch: 18, worth: 3 },
};

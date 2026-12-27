/* Writes the launcher icon from one set of rectangles: adaptive vector layers plus PNG
   fallbacks for Android 7. Usage: node tools/make-icons.mjs */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RES = join(dirname(fileURLToPath(import.meta.url)), '../app/src/main/res');
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright');

/* The player's defender seen from above, facing up, holding a crenellated wall. 108dp grid, 2dp pixels, inside the 66dp safe circle. */
const px = (color, x, y, w, h) => [color, 54 + x * 2, 55 + y * 2, w * 2, h * 2];
const defender = [
  px('#101913', -7, -6, 14, 12), px('#668957', -6, -4, 12, 9), px('#CAED9C', -6, -3, 3, 7), px('#CAED9C', 3, -3, 3, 7),
  px('#DBE5C5', -4, -5, 8, 8), px('#153327', -3, -6, 6, 3), px('#96EFD7', -2, -6, 4, 2),
  px('#181E19', 4, -11, 3, 9), px('#C5CBAC', 4, -12, 3, 3), px('#F4D075', 5, -11, 1, 1),
];
const wall = [
  px('#4C3420', -11, 7, 22, 4), px('#F4A867', -11, 6, 22, 4), px('#FFDF88', -11, 6, 22, 1),
  ...[-11, -5, 1, 7].flatMap(x => [px('#F4A867', x, 3, 4, 4), px('#FFDF88', x, 3, 4, 1)]),
];
const mark = [...defender, ...wall];
const ground = [['#1B2B20', 0, 0, 108, 108]];
for (let i = 0; i < 9; i++) ground.push(['#24382A', i * 12, 0, 1, 108], ['#24382A', 0, i * 12, 108, 1]);
ground.push(['#142018', 0, 78, 108, 30]);

const path = ([c, x, y, w, h], tint) => `    <path android:fillColor="${tint || c}" android:pathData="M${x},${y}h${w}v${h}h-${w}z" />`;
const vector = (rects, tint) => `<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp"\n    android:height="108dp"\n    android:viewportWidth="108"\n    android:viewportHeight="108">\n${rects.map(r => path(r, tint)).join('\n')}\n</vector>\n`;
// Themed icons keep only the silhouette: visor, rifle, shoulders and wall.
const mono = [px('', -6, -3, 3, 5), px('', 3, -3, 3, 5), px('', -4, -2, 8, 4), px('', -2, -6, 4, 2), px('', 4, -12, 3, 8), ...[-11, -5, 1, 7].map(x => px('', x, 3, 4, 3)), px('', -11, 6, 22, 5)];

writeFileSync(`${RES}/drawable/ic_launcher_foreground.xml`, vector(mark));
writeFileSync(`${RES}/drawable/ic_launcher_background.xml`, vector(ground));
writeFileSync(`${RES}/drawable/ic_launcher_monochrome.xml`, vector(mono, '#FFFFFF'));
writeFileSync(`${RES}/mipmap-anydpi-v26/ic_launcher.xml`, `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`);

const svg = (rects, box = '18 18 72 72', clip = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="100%" height="100%" shape-rendering="crispEdges" style="display:block;${clip}">${rects.map(([c, x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c || '#fff'}"/>`).join('')}</svg>`;
const browser = await chromium.launch(), page = await browser.newPage();
const shoot = async (size, html, file) => { await page.setViewportSize({ width: size, height: size }); await page.setContent(`<style>body{margin:0}</style>${html}`); await page.screenshot({ path: file, omitBackground: true }); };
for (const [dir, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  mkdirSync(`${RES}/mipmap-${dir}`, { recursive: true });
  await shoot(size, svg([...ground, ...mark], undefined, 'border-radius:18%'), `${RES}/mipmap-${dir}/ic_launcher.png`);
}
mkdirSync(join(RES, '../../../../docs'), { recursive: true });
await shoot(512, svg([...ground, ...mark]), join(RES, '../../../../docs/icon-512.png'));
await browser.close();

/* Validated localStorage. Anything malformed falls back to defaults. */
const PREFIX = 'bastion:';
const read = key => { try { return JSON.parse(localStorage.getItem(PREFIX + key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* storage full or blocked: play on */ } };
const clamp01 = n => Math.max(0, Math.min(1, n));

export function loadOptions(reducedMotion = false) {
  const base = { volume: .7, music: .45, shake: !reducedMotion, haptics: true, lefty: false, assist: false };
  const raw = read('options'), out = { ...base };
  if (raw && typeof raw === 'object') for (const k in base) {
    if (typeof base[k] === 'number') { if (Number.isFinite(raw[k])) out[k] = clamp01(raw[k]); }
    else if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  return out;
}
export const saveOptions = o => write('options', o);

export function loadRecords() {
  const raw = read('records'), out = { best: 0, wave: 0, kills: 0, runs: 0 };
  for (const k in out) { const n = raw?.[k]; if (Number.isSafeInteger(n) && n >= 0) out[k] = Math.min(n, 1e12); }
  return out;
}
export const saveRecords = r => write('records', r);

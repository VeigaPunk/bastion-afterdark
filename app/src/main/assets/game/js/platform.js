/* The only module that knows about the Android shell. Every call is a no-op without it. */
const host = window.AndroidHost || null;
const call = (name, ...args) => { try { if (host) return host[name](...args); } catch { /* bridge unavailable */ } };
const WEB_PATTERNS = { tick: 8, medium: 28, heavy: 60, unlock: [18, 50, 18, 50, 40], death: [70, 60, 160] };

export const platform = {
  android: !!host,
  version: call('version') || 'web',
  hapticsOn: true,
  /** kind: tick | medium | heavy | unlock | death */
  haptic(kind) {
    if (!this.hapticsOn) return;
    if (host) call('haptic', kind);
    else if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(WEB_PATTERNS[kind] || 10);
  },
  keepScreenOn(on) { call('keepScreenOn', !!on); },
  exit() { call('exitApp'); },
};

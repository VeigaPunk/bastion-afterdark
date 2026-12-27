/* Synthesised sound: the original's cues plus its looping bass line. Nothing is sampled or downloaded. */
const GAPS = { hit: .03, shot: .03, explode: .06, hurt: .06, ember: .05, empty: .08 };
const PATTERN = [0, 0, 7, 0, 0, 3, 7, 10];
const ARP = [0, 3, 7, 10, 12, 10, 7, 3]; // minor seventh, up and back
const AHEAD = .12;

export class Sound {
  constructor(options) { this.options = options; this.ctx = null; this.next = 0; this.step = 0; this.cues = {}; this.last = {}; this.held = false; }

  /** Create or resume the context. Call from a user gesture. */
  wake() {
    this.held = false;
    if (!this.ctx) {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
        this.master = ctx.createGain(); this.music = ctx.createGain();
        const comp = ctx.createDynamicsCompressor();
        this.music.connect(this.master); this.master.connect(comp); comp.connect(ctx.destination);
        this.master.gain.value = this.options.volume * .55; this.music.gain.value = this.options.music;
        this.noise = ctx.createBuffer(1, ctx.sampleRate * .5, ctx.sampleRate);
        const a = this.noise.getChannelData(0);
        for (let i = 0, seed = 17; i < a.length; i++) { seed = (seed * 16807) % 2147483647; a[i] = seed / 1073741824 - 1; }
        this.ctx = ctx;
      } catch { return; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this.mix();
  }
  /** Silence everything while the app is in the background. */
  suspend() { this.held = true; if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {}); }
  mix() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.options.volume * .55, this.ctx.currentTime, .02);
    this.music.gain.setTargetAtTime(this.options.music, this.ctx.currentTime, .02);
  }

  tone(f, end, dur, gain, wave = 'square', at = 0, out = this.master) {
    const t = at || this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = wave; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + dur);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.001, gain), t + .003); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + .01);
  }
  burst(dur, gain, freq, at = 0, out = this.master) {
    const t = at || this.ctx.currentTime, s = this.ctx.createBufferSource(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + dur);
  }

  play(id, n = 0) {
    this.cues[id] = (this.cues[id] || 0) + 1;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (GAPS[id] && now - (this.last[id] ?? -1) < GAPS[id]) return;
    this.last[id] = now;
    switch (id) {
      case 'shot':
        if (n === 1) { this.tone(95, 70, .14, .22, 'sawtooth'); this.burst(.14, .24, 2400); }
        else if (n === 2) this.tone(880, 440, .035, .12);
        else if (n === 3 || n === 5) { this.tone(n === 5 ? 120 : 170, 55, .16, .2, 'sawtooth'); this.burst(.1, .16, 1100); }
        else if (n === 4) { this.tone(1250, 260, .13, .1, 'sawtooth'); this.burst(.05, .08, 5200); }
        else { this.tone(420, 70, .07, .12); this.burst(.06, .10, 2400); }
        break;
      case 'explode': this.tone(110, 38, .42, .3, 'sawtooth'); this.burst(.35, .4, 800); break;
      case 'hurt': this.tone(300, 120, .09, .22, 'sawtooth'); this.burst(.09, .15, 800); break;
      case 'hit': this.tone(160, 70, .06, .055, 'triangle'); break;
      case 'pickup': this.tone(660, 990, .09, .16); break;
      case 'empty': this.tone(180, 90, .025, .08); break;
      case 'ember': this.tone(520, 180, .16, .07, 'sawtooth'); break;
      case 'pulse': this.tone(62, 44, .14, .26, 'sine'); this.tone(58, 40, .14, .18, 'sine', now + .19); break;
      case 'death': [196, 155, 131, 98].forEach((f, i) => this.tone(f, f * .8, .24, .18, 'sawtooth', now + i * .12)); break;
      case 'unlock': case 'wave': [262, 330, 392, 524].forEach((f, i) => this.tone(f, f, .13, .10, 'square', now + i * .065)); break;
      case 'special': this.tone(200, 600, .28, .10); break;
      case 'clear': [392, 494, 587, 784].forEach((f, i) => this.tone(f, f, .16, .09, 'triangle', now + i * .08)); break;
      case 'count': this.tone(660, 660, .07, .11); break;
      case 'go': this.tone(990, 1320, .16, .12); break;
      default: this.tone(520, 780, .07, .09);
    }
  }

  /** Schedule the bass line slightly ahead of the clock. `mood`: 'combat' | 'calm' | null for silence.
      `heat` (0-3) follows the streak: the longer it holds, the more of the band plays. */
  tick(mood, deathmatch, heat = 0) {
    if (!this.ctx || this.ctx.state !== 'running' || !mood || this.options.music === 0) { this.next = 0; return; }
    const now = this.ctx.currentTime, combat = mood === 'combat', dur = 60 / (combat ? 128 : 100) / 2;
    if (this.next < now) this.next = now + .02;
    while (this.next < now + AHEAD) {
      const t = this.next, step = this.step++ % 32, out = this.music;
      const note = (deathmatch ? 73.42 : 65.41) * 2 ** (PATTERN[Math.floor(step / 4) % 8] / 12);
      this.tone(note, note, dur * .8, .13, 'triangle', t, out);
      if (step % 4 === 0) this.tone(85, 38, .1, .11, 'sine', t, out);
      if (combat && step % 2) this.burst(.023, .027, 3500, t, out);
      if (step % 4 === 2) this.tone(note * 4, note * 4, .13, .045, 'square', t, out);
      if (combat && heat >= 1 && step % 4 === 2) this.tone(85, 38, .1, .08, 'sine', t, out);
      if (combat && heat >= 2) this.tone(note * 8 * 2 ** (ARP[step % 8] / 12), note * 8 * 2 ** (ARP[step % 8] / 12), dur * .55, .02, 'square', t, out);
      if (combat && heat >= 3) { if (step % 8 === 4) this.burst(.09, .07, 1800, t, out); this.tone(note * 2, note * 2, dur * .5, .028, 'sawtooth', t, out); }
      this.next += dur;
    }
  }
}

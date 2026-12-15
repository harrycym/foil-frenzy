// Foil Frenzy sound: WebAudio synth SFX (no assets) + optional ElevenLabs mp3 voice/samples.

export type SfxName =
  | 'tap' | 'whoosh' | 'shake' | 'tear' | 'flip'
  | 'reveal0' | 'reveal1' | 'reveal2' | 'reveal3' | 'reveal4'
  | 'coin' | 'sell' | 'xp' | 'levelup' | 'combo' | 'error' | 'drumroll' | 'charge';
export type VoiceName = 'rare' | 'epic' | 'legendary' | 'mythic' | 'combo' | 'levelup';
export interface SfxOpts { level?: number; count?: number }

const MUTE_KEY = 'ff.muted';
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* private mode */ }

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

function ac(): AudioContext | null {
  if (ctx) return ctx;
  const AC: typeof AudioContext | undefined =
    (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 8;
  comp.ratio.value = 12;
  comp.attack.value = 0.002;
  comp.release.value = 0.15;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.05;
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(comp).connect(limiter).connect(ctx.destination);
  const len = ctx.sampleRate;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

/** Call from the first user gesture (touchend/click). iOS-safe: resumes and plays a silent buffer. */
export function unlockAudio(): void {
  const c = ac();
  if (!c) return;
  if (c.state !== 'running') c.resume().catch(() => {});
  try {
    const b = c.createBufferSource();
    b.buffer = c.createBuffer(1, 1, 22050);
    b.connect(c.destination);
    b.start(0);
  } catch { /* ignore */ }
}

export function setMuted(b: boolean): void {
  muted = b;
  try { localStorage.setItem(MUTE_KEY, b ? '1' : '0'); } catch { /* ignore */ }
  if (ctx && master) master.gain.setTargetAtTime(b ? 0 : 0.8, ctx.currentTime, 0.02);
}
export function isMuted(): boolean { return muted; }

// ---------- primitives ----------
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function env(g: GainNode, t: number, peak: number, a: number, d: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function tone(freq: number, t: number, dur: number, opts: {
  type?: OscillatorType; vol?: number; attack?: number; to?: number; detune?: number; dest?: AudioNode;
} = {}) {
  const c = ctx!;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  if (opts.detune) o.detune.value = opts.detune;
  env(g, t, opts.vol ?? 0.3, opts.attack ?? 0.005, dur);
  o.connect(g).connect(opts.dest ?? master!);
  o.start(t);
  o.stop(t + (opts.attack ?? 0.005) + dur + 0.05);
}

function noise(t: number, dur: number, opts: {
  type?: BiquadFilterType; freq?: number; to?: number; q?: number; vol?: number; attack?: number;
} = {}) {
  const c = ctx!;
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = c.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.frequency.setValueAtTime(opts.freq ?? 2000, t);
  if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  f.Q.value = opts.q ?? 1;
  const g = c.createGain();
  env(g, t, opts.vol ?? 0.3, opts.attack ?? 0.003, dur);
  s.connect(f).connect(g).connect(master!);
  s.start(t, Math.random() * 0.5);
  s.stop(t + (opts.attack ?? 0.003) + dur + 0.05);
}

function sparkles(t: number, n: number, spread: number, base = 84) {
  const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19];
  for (let i = 0; i < n; i++) {
    const m = base + scale[Math.floor(Math.random() * scale.length)];
    tone(mtof(m), t + Math.random() * spread, 0.12 + Math.random() * 0.1, { type: 'triangle', vol: 0.07 });
  }
}

function chord(midis: number[], t: number, dur: number, type: OscillatorType, vol: number, attack = 0.01) {
  for (const m of midis) {
    tone(mtof(m), t, dur, { type, vol, attack, detune: -6 });
    tone(mtof(m), t, dur, { type, vol: vol * 0.7, attack, detune: 7 });
  }
}

// brass-ish: sawtooth through a lowpass that opens quickly
function brass(midis: number[], t: number, dur: number, vol = 0.12) {
  const c = ctx!;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(400, t);
  f.frequency.exponentialRampToValueAtTime(3500, t + 0.06);
  f.frequency.exponentialRampToValueAtTime(1200, t + dur);
  f.connect(master!);
  for (const m of midis) {
    tone(mtof(m), t, dur, { type: 'sawtooth', vol, attack: 0.02, detune: -5, dest: f });
    tone(mtof(m), t, dur, { type: 'sawtooth', vol: vol * 0.7, attack: 0.02, detune: 6, dest: f });
  }
}

// ---------- sfx ----------
type Synth = (t: number, o: SfxOpts) => void | (() => void);

const SYNTHS: Record<SfxName, Synth> = {
  tap(t, o) {
    const lvl = Math.max(0, Math.min(20, o.level ?? 0));
    const f = mtof(76 + lvl);
    tone(f, t, 0.06, { type: 'triangle', vol: 0.25, attack: 0.001 });
    tone(f * 2, t, 0.03, { type: 'sine', vol: 0.1, attack: 0.001 });
    noise(t, 0.015, { type: 'highpass', freq: 5000, vol: 0.1 });
  },
  whoosh(t) {
    noise(t, 0.35, { type: 'bandpass', freq: 400, to: 3500, q: 1.5, vol: 0.35, attack: 0.12 });
  },
  shake(t) {
    for (let i = 0; i < 6; i++) noise(t + i * 0.055, 0.04, { type: 'bandpass', freq: 3000 + (i % 2) * 1500, q: 2, vol: 0.22 });
  },
  tear(t) {
    // jagged rip: many tiny bursts with a sweeping filter
    for (let i = 0; i < 14; i++) {
      const tt = t + i * 0.022 + Math.random() * 0.01;
      noise(tt, 0.03 + Math.random() * 0.03, { type: 'bandpass', freq: 1500 + i * 250, q: 0.8, vol: 0.18 + Math.random() * 0.1 });
    }
    noise(t, 0.35, { type: 'highpass', freq: 1200, to: 6000, vol: 0.18, attack: 0.02 });
  },
  flip(t) {
    noise(t, 0.08, { type: 'bandpass', freq: 1200, to: 4000, q: 1.2, vol: 0.3 });
    tone(220, t + 0.02, 0.05, { type: 'triangle', vol: 0.12, to: 440 });
  },
  reveal0(t) {
    sparkles(t, 3, 0.1, 88);
  },
  reveal1(t) {
    tone(mtof(84), t, 0.35, { type: 'triangle', vol: 0.22 });
    tone(mtof(88), t + 0.09, 0.5, { type: 'triangle', vol: 0.22 });
    tone(mtof(96), t + 0.09, 0.3, { type: 'sine', vol: 0.06 });
  },
  reveal2(t) {
    [72, 76, 79, 84].forEach((m, i) => tone(mtof(m), t + i * 0.07, 0.4, { type: 'triangle', vol: 0.2 }));
    sparkles(t + 0.25, 8, 0.4, 88);
  },
  reveal3(t) {
    brass([60, 64, 67, 72], t, 0.9, 0.09);
    tone(mtof(48), t, 0.5, { type: 'triangle', vol: 0.25 });
    noise(t, 1.0, { type: 'highpass', freq: 6000, vol: 0.12, attack: 0.5 }); // cymbal swell
    noise(t, 0.12, { type: 'lowpass', freq: 400, vol: 0.4 }); // impact
    sparkles(t + 0.3, 16, 1.0, 86);
  },
  reveal4(t) {
    // drop (audible on phones: starts mid, drops low)
    tone(220, t, 0.6, { type: 'sine', vol: 0.4, to: 45 });
    tone(440, t, 0.4, { type: 'triangle', vol: 0.15, to: 90 });
    noise(t, 0.25, { type: 'lowpass', freq: 800, vol: 0.4 });
    // choir-like pad: detuned saws through a vowel-ish bandpass
    const c = ctx!;
    const f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
    f.connect(master!);
    for (const m of [57, 64, 69, 73, 76]) {
      for (const d of [-12, 0, 11]) tone(mtof(m), t + 0.15, 2.2, { type: 'sawtooth', vol: 0.05, attack: 0.5, detune: d, dest: f });
    }
    // rising cascade
    const arp = [69, 73, 76, 81, 85, 88, 93, 97, 100];
    arp.forEach((m, i) => tone(mtof(m), t + 0.3 + i * 0.09, 0.35, { type: 'triangle', vol: 0.15 }));
    noise(t + 0.3, 1.4, { type: 'highpass', freq: 7000, vol: 0.12, attack: 1.0 });
    sparkles(t + 1.0, 24, 1.4, 88);
  },
  coin(t, o) {
    const n = Math.max(1, Math.min(30, o.count ?? 1));
    const gap = n > 1 ? Math.max(0.035, 0.5 / n) : 0;
    for (let i = 0; i < n; i++) {
      const tt = t + i * gap;
      const j = n > 1 ? Math.random() * 2 : 0;
      tone(mtof(93 + j), tt, 0.08, { type: 'square', vol: 0.07, attack: 0.001 });
      tone(mtof(100 + j), tt + 0.05, 0.25, { type: 'square', vol: 0.07, attack: 0.001 });
    }
  },
  sell(t) {
    noise(t, 0.06, { type: 'bandpass', freq: 3000, vol: 0.2 });
    tone(mtof(79), t, 0.1, { type: 'square', vol: 0.08 });
    tone(mtof(84), t + 0.07, 0.1, { type: 'square', vol: 0.08 });
    tone(mtof(91), t + 0.14, 0.3, { type: 'square', vol: 0.08 });
  },
  xp(t) {
    tone(mtof(79), t, 0.18, { type: 'sine', vol: 0.2, to: mtof(91) });
    tone(mtof(91), t + 0.12, 0.15, { type: 'triangle', vol: 0.08 });
  },
  levelup(t) {
    const notes: [number, number, number][] = [[67, 0, 0.12], [72, 0.12, 0.12], [76, 0.24, 0.12], [79, 0.36, 0.6]];
    for (const [m, dt, d] of notes) brass([m, m - 12], t + dt, d, 0.08);
    chord([72, 76, 79, 84], t + 0.36, 0.7, 'triangle', 0.05);
    sparkles(t + 0.4, 10, 0.6, 88);
  },
  combo(t, o) {
    const up = Math.min(12, o.level ?? 0);
    [0, 4, 7, 12].forEach((s, i) => tone(mtof(72 + up + s), t + i * 0.045, 0.12, { type: 'square', vol: 0.07 }));
    noise(t, 0.08, { type: 'highpass', freq: 4000, vol: 0.1 });
  },
  error(t) {
    tone(180, t, 0.18, { type: 'triangle', vol: 0.3, to: 120 });
    tone(360, t, 0.08, { type: 'sine', vol: 0.08, to: 240 });
  },
  drumroll(t) {
    const c = ctx!;
    let stopped = false;
    let next = t;
    let gap = 0.09;
    const start = t;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (stopped) return;
      const horizon = c.currentTime + 0.12;
      while (next < horizon) {
        const age = next - start;
        noise(next, 0.05, { type: 'bandpass', freq: 2200, q: 0.7, vol: 0.12 + Math.min(0.12, age * 0.04) });
        tone(200, next, 0.03, { type: 'triangle', vol: 0.06 });
        gap = Math.max(0.028, gap * 0.96);
        next += gap;
      }
      timer = setTimeout(schedule, 40);
    };
    schedule();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (ctx) {
        noise(ctx.currentTime, 0.4, { type: 'highpass', freq: 5000, vol: 0.15 }); // crash
        tone(120, ctx.currentTime, 0.15, { type: 'sine', vol: 0.3, to: 70 });
      }
    };
  },
  charge(t, o) {
    const lvl = Math.max(0, Math.min(1, o.level ?? 0));
    const f = 200 * Math.pow(2, lvl * 2.5);
    tone(f, t, 0.09, { type: 'sawtooth', vol: 0.05 + lvl * 0.04, to: f * 1.06 });
    tone(f * 2, t, 0.06, { type: 'sine', vol: 0.06 });
  },
};

const NOOP = () => {};

/** Play a synth sound. `drumroll` returns a stop function. */
export function sfx(name: SfxName, opts: SfxOpts = {}): () => void {
  if (muted) return NOOP;
  const c = ac();
  if (!c || !master) return NOOP;
  if (c.state === 'suspended') c.resume().catch(() => {});
  const fn = SYNTHS[name];
  if (!fn) return NOOP;
  try {
    const r = fn(c.currentTime + 0.005, opts);
    return typeof r === 'function' ? r : NOOP;
  } catch {
    return NOOP;
  }
}

// ---------- mp3 files (voice + samples) ----------
// Decoded into AudioBuffers so they go through the same compressor. Missing files are remembered.
const BASE = ((import.meta as any).env?.BASE_URL ?? '/') + 'sfx/';
const buffers = new Map<string, Promise<AudioBuffer | null>>();

function load(name: string): Promise<AudioBuffer | null> {
  let p = buffers.get(name);
  if (!p) {
    const c = ac();
    p = !c ? Promise.resolve(null) : fetch(BASE + name + '.mp3')
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => (ab && ab.byteLength > 512 ? c.decodeAudioData(ab) : null))
      .catch(() => null);
    buffers.set(name, p);
  }
  return p;
}

function playBuffer(buf: AudioBuffer, vol = 1) {
  const c = ctx!;
  const s = c.createBufferSource();
  s.buffer = buf;
  const g = c.createGain();
  g.gain.value = vol;
  s.connect(g).connect(master!);
  s.start();
}

/** Preload mp3s lazily (e.g. after unlockAudio) so the first play is instant. */
export function preloadFiles(names: string[] = ['rare', 'epic', 'legendary', 'mythic', 'combo', 'levelup', 'tear', 'reveal3', 'reveal4', 'coins']): void {
  for (const n of names) load(n);
}

/** Announcer voice line; silently does nothing if the file is missing. */
export function voice(name: VoiceName): void {
  if (muted || !ac()) return;
  load(name).then((b) => { if (b && !muted) playBuffer(b, 0.9); });
}

const SAMPLE_FALLBACK: Record<string, SfxName> = { coins: 'coin' };

/** Play public/sfx/<name>.mp3 if available, else the synth sfx of the same name. */
export function sample(name: SfxName | 'coins', opts: SfxOpts = {}): void {
  if (muted || !ac()) return;
  const synth = (SAMPLE_FALLBACK[name] ?? name) as SfxName;
  const p = buffers.get(name);
  if (!p) {
    // first use: synth now (zero latency), load for next time
    load(name);
    sfx(synth, name === 'coins' ? { count: 8, ...opts } : opts);
    return;
  }
  p.then((b) => {
    if (muted) return;
    if (b) playBuffer(b);
    else sfx(synth, name === 'coins' ? { count: 8, ...opts } : opts);
  });
}

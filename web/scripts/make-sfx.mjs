#!/usr/bin/env node
// Generates voice lines + sound effects for Foil Frenzy via ElevenLabs.
// Usage: node scripts/make-sfx.mjs   (reads ELEVENLABS_API_KEY from env; never prints it)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) {
  console.log('ELEVENLABS_API_KEY not set');
  process.exit(0);
}

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sfx');
mkdirSync(OUT, { recursive: true });
const API = 'https://api.elevenlabs.io';
const headers = { 'xi-api-key': KEY, 'Content-Type': 'application/json' };

const VOICES = {
  rare: 'Rare!',
  epic: 'Epic!',
  legendary: 'Legendary!!',
  mythic: 'MYTHIC!!!',
  combo: 'Combo!',
  levelup: 'Level up!',
};
const SFX = {
  tear: ['foil card pack being ripped open, crisp', 0.6],
  reveal3: ['epic golden treasure reveal, magical shimmer and brass hit', 1.6],
  reveal4: ['legendary jackpot reveal, choir and sparkles', 2.5],
  coins: ['coins pouring', 0.8],
};

const PREFERRED = ['Liam', 'Will', 'Charlie', 'Chris', 'Eric', 'Brian', 'Adam', 'Josh', 'Arnold', 'Roger'];

async function pickVoice() {
  const fallback = 'TX3LPaxmHKxFdv7VOQHJ'; // Liam (premade)
  try {
    const r = await fetch(`${API}/v1/voices`, { headers: { 'xi-api-key': KEY } });
    if (!r.ok) return fallback;
    const { voices = [] } = await r.json();
    const premade = voices.filter((v) => v.category === 'premade');
    const score = (v) => {
      const d = JSON.stringify(v.labels || {}).toLowerCase() + ' ' + (v.description || '').toLowerCase();
      let s = 0;
      if (/energetic|excited|hyped|upbeat/.test(d)) s += 3;
      if (/announc|game|sport|narrat/.test(d)) s += 2;
      if (/male/.test(d) && !/female/.test(d)) s += 1;
      const p = PREFERRED.findIndex((n) => v.name.startsWith(n));
      if (p >= 0) s += 2 - p * 0.1;
      return s;
    };
    premade.sort((a, b) => score(b) - score(a));
    return premade[0]?.voice_id || fallback;
  } catch {
    return fallback;
  }
}

async function generate(file, req) {
  const path = join(OUT, file);
  if (existsSync(path)) {
    console.log(`${file} exists, skipped`);
    return;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(req.url, { method: 'POST', headers, body: JSON.stringify(req.body) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 1000) throw new Error('response too small');
      writeFileSync(path, buf);
      console.log(`${file} ${buf.length} bytes`);
      return;
    } catch (e) {
      if (attempt === 1) console.log(`${file} FAILED (${e.message})`);
    }
  }
}

const needVoice = Object.keys(VOICES).some((n) => !existsSync(join(OUT, `${n}.mp3`)));
const voiceId = needVoice ? await pickVoice() : null;

for (const [name, text] of Object.entries(VOICES)) {
  await generate(`${name}.mp3`, {
    url: `${API}/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    body: { text, model_id: 'eleven_multilingual_v2' },
  });
}
for (const [name, [text, duration_seconds]] of Object.entries(SFX)) {
  await generate(`${name}.mp3`, {
    url: `${API}/v1/sound-generation`,
    body: { text, duration_seconds, prompt_influence: 0.6 },
  });
}

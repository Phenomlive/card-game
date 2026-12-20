/**
 * Sound effects, synthesised with the Web Audio API: no audio files to download or license.
 * Browsers only allow audio after the player has interacted with the page, so the audio context is
 * created on the first click or key press.
 */

export type SoundName = 'deal' | 'play' | 'trick' | 'trickMine' | 'turn' | 'tick' | 'error' | 'reveal' | 'handOver' | 'win' | 'lose';

const KEY = 'cardtable-sound';
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let muted = localStorage.getItem(KEY) === 'off';
const listeners = new Set<(m: boolean) => void>();

function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    // One second of white noise, reused for card swishes and snaps.
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
}

export function isMuted() {
  return muted;
}

export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem(KEY, m ? 'off' : 'on');
  } catch {}
  listeners.forEach(f => f(m));
}

export function onMuteChange(f: (m: boolean) => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** A burst of filtered noise: the sound of a card sliding or snapping. */
function swish(at: number, dur: number, freq: number, gain: number, q = 0.8) {
  if (!ctx || !master || !noise) return;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, at);
  f.frequency.exponentialRampToValueAtTime(freq * 0.55, at + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(master);
  src.start(at, Math.random() * 0.5, dur + 0.05);
}

/** A soft bell-like tone. */
function tone(at: number, freq: number, dur: number, gain: number, type: OscillatorType = 'sine') {
  if (!ctx || !master) return;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master);
  o.start(at);
  o.stop(at + dur + 0.05);
}

export function play(name: SoundName, count = 1) {
  if (muted || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime + 0.01;
  switch (name) {
    case 'deal':
      // A quick riffle: one short swish per card, capped so long deals don't drag.
      for (let i = 0; i < Math.min(count, 16); i++) swish(t + i * 0.045, 0.07, 3200 + Math.random() * 800, 0.22);
      break;
    case 'play':
      swish(t, 0.09, 2400, 0.35, 1.2);
      tone(t, 140, 0.08, 0.12, 'triangle');
      break;
    case 'trick':
      swish(t, 0.22, 1800, 0.18, 0.6);
      swish(t + 0.06, 0.18, 1500, 0.14, 0.6);
      break;
    case 'trickMine':
      swish(t, 0.2, 1900, 0.2, 0.6);
      tone(t + 0.05, 880, 0.18, 0.08);
      tone(t + 0.12, 1318.5, 0.24, 0.07);
      break;
    case 'turn':
      tone(t, 659.3, 0.22, 0.12);
      tone(t + 0.11, 987.8, 0.3, 0.1);
      break;
    case 'tick':
      tone(t, 1600, 0.05, 0.08, 'square');
      break;
    case 'error':
      tone(t, 180, 0.16, 0.12, 'sawtooth');
      tone(t + 0.12, 150, 0.2, 0.1, 'sawtooth');
      break;
    case 'reveal':
      tone(t, 523.3, 0.3, 0.1, 'triangle');
      tone(t + 0.09, 784, 0.4, 0.1, 'triangle');
      break;
    case 'handOver':
      [523.3, 659.3, 784].forEach((f, i) => tone(t + i * 0.09, f, 0.35, 0.09));
      break;
    case 'win':
      [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone(t + i * 0.12, f, 0.5, 0.11, 'triangle'));
      break;
    case 'lose':
      [392, 349.2, 311.1, 261.6].forEach((f, i) => tone(t + i * 0.16, f, 0.45, 0.1, 'triangle'));
      break;
  }
}

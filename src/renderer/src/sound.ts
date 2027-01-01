import type { BuiltinSound, Settings } from '../../shared/ipc';

let ctx: AudioContext | null = null;
const audio = () => (ctx ??= new AudioContext());

/** One decaying partial. */
function tone(c: AudioContext, out: AudioNode, freq: number, start: number, dur: number, gain: number, type: OscillatorType = 'sine') {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(out);
  o.start(start);
  o.stop(start + dur + 0.05);
}

function synth(kind: BuiltinSound, volume: number) {
  const c = audio();
  void c.resume();
  const out = c.createGain();
  out.gain.value = volume * 0.5;
  out.connect(c.destination);
  const t = c.currentTime + 0.02;
  if (kind === 'chime') {
    // two bright glassy notes, a rising fifth
    for (const [f, dt] of [[1318.5, 0], [1975.5, 0.14]] as const) {
      tone(c, out, f, t + dt, 1.2, 0.5);
      tone(c, out, f * 2.01, t + dt, 0.5, 0.12);
    }
  } else if (kind === 'harp') {
    // plucked rising arpeggio, C major add9
    [523.25, 659.25, 783.99, 1046.5, 1174.66].forEach((f, i) => {
      tone(c, out, f, t + i * 0.085, 1.4, 0.32, 'triangle');
      tone(c, out, f * 2, t + i * 0.085, 0.35, 0.08);
    });
  } else {
    // church-bell-like inharmonic partials with a long tail
    const base = 392;
    for (const [r, g, d] of [[0.5, 0.35, 3.2], [1, 0.5, 2.6], [1.19, 0.22, 2], [1.56, 0.18, 1.6], [2.0, 0.2, 1.4], [2.76, 0.12, 1], [5.4, 0.05, 0.5]] as const)
      tone(c, out, base * r, t, d, g);
  }
}

let current: HTMLAudioElement | null = null;

/** Plays the configured sound. Returns false if a custom file could not be read. */
export async function playSound(s: Settings['sound']): Promise<boolean> {
  if (s.choice !== 'custom') {
    synth(s.choice, s.volume);
    return true;
  }
  if (!s.customPath) return false;
  const url = await window.archangel.readSoundFile(s.customPath);
  if (!url) return false;
  current?.pause();
  current = new Audio(url);
  current.volume = s.volume;
  await current.play().catch(() => undefined);
  return true;
}

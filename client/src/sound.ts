let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (Ctor) audioCtx = new Ctor();
  }
  if (audioCtx?.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, durationSec: number, type: OscillatorType = 'sine', volume = 0.08): void {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + durationSec);
}

export const sounds = {
  buzz: () => {
    playTone(620, 0.14, 'triangle', 0.12);
    setTimeout(() => playTone(880, 0.12, 'triangle', 0.08), 60);
  },
  falseStart: () => playTone(160, 0.22, 'sawtooth', 0.07),
  correct: () => {
    playTone(523, 0.12, 'triangle', 0.09);
    setTimeout(() => playTone(659, 0.12, 'triangle', 0.09), 110);
    setTimeout(() => playTone(784, 0.25, 'triangle', 0.09), 220);
  },
  wrong: () => {
    playTone(220, 0.22, 'sawtooth', 0.08);
    setTimeout(() => playTone(165, 0.3, 'sawtooth', 0.08), 160);
  },
  openBuzz: () => playTone(440, 0.08, 'sine', 0.06),
};

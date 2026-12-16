let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let compressor: DynamicsCompressorNode | null = null;
let noiseBuffer: AudioBuffer | null = null;

let masterVolume = 1.0; // Default to MAX loudness
let musicTimer: number | null = null;
let musicPlaying = false;
let musicHypeMode = false;
let stepIndex = 0;

function ensureAudioGraph(): { ctx: AudioContext; out: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!audioCtx) {
    audioCtx = new Ctx();
    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-10, audioCtx.currentTime);
    compressor.knee.setValueAtTime(12, audioCtx.currentTime);
    compressor.ratio.setValueAtTime(12, audioCtx.currentTime);
    compressor.attack.setValueAtTime(0.003, audioCtx.currentTime);
    compressor.release.setValueAtTime(0.15, audioCtx.currentTime);

    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(masterVolume * 1.35, audioCtx.currentTime);

    masterGain.connect(compressor);
    compressor.connect(audioCtx.destination);
  }

  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }

  return { ctx: audioCtx, out: masterGain! };
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 2.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

export function setMasterVolume(volume: number): void {
  masterVolume = Math.max(0, Math.min(1, volume));
  if (audioCtx && masterGain) {
    masterGain.gain.setTargetAtTime(masterVolume * 1.35, audioCtx.currentTime, 0.02);
  }
}

export function unlockAudio(): void {
  ensureAudioGraph();
}

export function setMusicHypeMode(active: boolean): void {
  musicHypeMode = active;
}

function triggerKick(ctx: AudioContext, out: AudioNode, time: number, level = 0.85): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(155, time);
  osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);

  gain.gain.setValueAtTime(level, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.19);

  osc.connect(gain);
  gain.connect(out);

  osc.start(time);
  osc.stop(time + 0.2);
}

function triggerSnare(ctx: AudioContext, out: AudioNode, time: number, level = 0.5): void {
  // Noise burst
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1800, time);
  filter.Q.setValueAtTime(0.9, time);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(level, time);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);

  src.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(out);
  src.start(time);
  src.stop(time + 0.15);

  // Snare body
  const osc = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(210, time);
  osc.frequency.exponentialRampToValueAtTime(110, time + 0.07);
  bodyGain.gain.setValueAtTime(level * 0.65, time);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);

  osc.connect(bodyGain);
  bodyGain.connect(out);
  osc.start(time);
  osc.stop(time + 0.1);
}

function triggerHiHat(ctx: AudioContext, out: AudioNode, time: number, open = false): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(7500, time);

  const gain = ctx.createGain();
  const dur = open ? 0.12 : 0.045;
  gain.gain.setValueAtTime(open ? 0.24 : 0.16, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(time);
  src.stop(time + dur + 0.01);
}

function triggerBass(ctx: AudioContext, out: AudioNode, time: number, freq: number, dur: number): void {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(freq, time);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(950, time);
  filter.frequency.exponentialRampToValueAtTime(240, time + dur);

  gain.gain.setValueAtTime(0.38, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(out);

  osc.start(time);
  osc.stop(time + dur + 0.02);
}

function triggerLead(ctx: AudioContext, out: AudioNode, time: number, freq: number, dur: number, level = 0.26): void {
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gain = ctx.createGain();

  osc1.type = 'square';
  osc2.type = 'sawtooth';
  osc1.frequency.setValueAtTime(freq, time);
  osc2.frequency.setValueAtTime(freq * 1.004, time); // Slight chorus detune for big party sound

  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(level, time + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

  osc1.connect(gain);
  osc2.connect(gain);
  gain.connect(out);

  osc1.start(time);
  osc2.start(time);
  osc1.stop(time + dur + 0.02);
  osc2.stop(time + dur + 0.02);
}

function triggerChordStab(ctx: AudioContext, out: AudioNode, time: number, freqs: number[], dur = 0.22): void {
  freqs.forEach((f) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.14, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  });
}

// 4-bar upbeat happy party progression: C -> G -> Am -> F (32 eighth-note steps)
const BAR_CHORDS: number[][] = [
  [261.63, 329.63, 392.0], // C major
  [392.0, 493.88, 587.33], // G major
  [220.0, 261.63, 329.63], // A minor
  [349.23, 440.0, 523.25]  // F major
];

const BAR_BASS: number[] = [130.81, 98.0, 110.0, 87.31];

const HAPPY_MELODY: (number | null)[] = [
  523.25, 659.25, 783.99, 659.25, 1046.5, null, 783.99, 659.25,
  587.33, 783.99, 987.77, 783.99, 1174.66, null, 987.77, 783.99,
  659.25, 880.0, 1046.5, 880.0, 1318.51, null, 1046.5, 880.0,
  698.46, 880.0, 1046.5, 880.0, 1396.91, 1318.51, 1174.66, 1046.5
];

function playMusicStep(): void {
  if (!musicPlaying) return;
  const graph = ensureAudioGraph();
  if (!graph || graph.ctx.state !== 'running') return;

  const { ctx, out } = graph;
  const now = ctx.currentTime + 0.02;
  const step = stepIndex % 32;
  const bar = Math.floor(step / 8);
  const beatInBar = step % 8;

  // Driving 4-on-the-floor kick
  if (beatInBar % 2 === 0) {
    triggerKick(ctx, out, now, musicHypeMode ? 0.95 : 0.8);
  }

  // Snare / clap on beats 2 & 4 (plus hype snare roll when spinning)
  if (beatInBar === 2 || beatInBar === 6) {
    triggerSnare(ctx, out, now, 0.52);
  } else if (musicHypeMode && beatInBar % 2 === 1) {
    triggerSnare(ctx, out, now, 0.28);
  }

  // Crisp hi-hats
  triggerHiHat(ctx, out, now, beatInBar % 2 === 1);

  // Bouncy octave bassline
  const baseBass = BAR_BASS[bar];
  const bassFreq = beatInBar % 2 === 0 ? baseBass : baseBass * 2;
  triggerBass(ctx, out, now, bassFreq, 0.18);

  // Bright party chord stabs on syncopated beats
  if (beatInBar === 0 || beatInBar === 3 || beatInBar === 6) {
    triggerChordStab(ctx, out, now, BAR_CHORDS[bar], 0.2);
  }

  // Happy melody hook (octave boost during spin hype!)
  const note = HAPPY_MELODY[step];
  if (note) {
    const freq = musicHypeMode ? note * 1.0 : note;
    triggerLead(ctx, out, now, freq, 0.19, musicHypeMode ? 0.3 : 0.22);
  }

  stepIndex++;
}

export function startBackgroundMusic(): void {
  const graph = ensureAudioGraph();
  if (!graph) return;
  if (musicPlaying) return;

  musicPlaying = true;
  stepIndex = 0;
  // 132 BPM -> eighth note = ~227ms
  playMusicStep();
  musicTimer = window.setInterval(playMusicStep, 227);
}

export function stopBackgroundMusic(): void {
  musicPlaying = false;
  if (musicTimer !== null) {
    window.clearInterval(musicTimer);
    musicTimer = null;
  }
}

export function playTick(enabled: boolean): void {
  if (!enabled) return;
  const graph = ensureAudioGraph();
  if (!graph) return;

  const { ctx, out } = graph;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1150, now);
  osc.frequency.exponentialRampToValueAtTime(340, now + 0.035);

  gain.gain.setValueAtTime(0.45, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

  osc.connect(gain);
  gain.connect(out);

  osc.start(now);
  osc.stop(now + 0.05);
}

export function playStartHorn(enabled: boolean): void {
  if (!enabled) return;
  const graph = ensureAudioGraph();
  if (!graph) return;

  const { ctx, out } = graph;
  const now = ctx.currentTime;

  // Punchy stadium airhorn blast
  [392, 493.88, 587.33, 783.99].forEach((freq) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.linearRampToValueAtTime(freq * 1.03, now + 0.32);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.03);
    gain.gain.setValueAtTime(0.16, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.45);
  });
}

function scheduleRealisticQuack(
  ctx: AudioContext,
  out: AudioNode,
  startTime: number,
  options?: { pitchScale?: number; level?: number; duration?: number }
): void {
  const pitchScale = options?.pitchScale ?? 0.88 + Math.random() * 0.28;
  const level = options?.level ?? 0.42;
  const dur = options?.duration ?? 0.14 + Math.random() * 0.045;

  // Glottal buzz carrier (sawtooth + pulse-like detuned harmonic)
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc2.type = 'square';

  const baseF0 = 215 * pitchScale;
  osc1.frequency.setValueAtTime(baseF0 * 1.16, startTime);
  osc1.frequency.exponentialRampToValueAtTime(baseF0 * 1.04, startTime + dur * 0.35);
  osc1.frequency.exponentialRampToValueAtTime(baseF0 * 0.78, startTime + dur);

  osc2.frequency.setValueAtTime(baseF0 * 2.31, startTime);
  osc2.frequency.exponentialRampToValueAtTime(baseF0 * 1.54, startTime + dur);

  // Subtle throat rasp LFO for authentic duck vocal-cord rattle
  const raspLfo = ctx.createOscillator();
  const raspDepth = ctx.createGain();
  raspLfo.type = 'sine';
  raspLfo.frequency.setValueAtTime(38 + Math.random() * 12, startTime);
  raspDepth.gain.setValueAtTime(16 * pitchScale, startTime);
  raspLfo.connect(raspDepth);
  raspDepth.connect(osc1.frequency);

  const sourceMix = ctx.createGain();
  sourceMix.gain.setValueAtTime(1.0, startTime);
  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(0.32, startTime);

  osc1.connect(sourceMix);
  osc2.connect(osc2Gain);
  osc2Gain.connect(sourceMix);

  // Formant 1 (nasal throat resonance)
  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.setValueAtTime(980 * pitchScale, startTime);
  f1.frequency.exponentialRampToValueAtTime(620 * pitchScale, startTime + dur);
  f1.Q.setValueAtTime(4.2, startTime);

  // Formant 2 (bright "kwaaack" nasal bite)
  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.setValueAtTime(2250 * pitchScale, startTime);
  f2.frequency.exponentialRampToValueAtTime(1320 * pitchScale, startTime + dur);
  f2.Q.setValueAtTime(5.2, startTime);

  const f1Gain = ctx.createGain();
  const f2Gain = ctx.createGain();
  f1Gain.gain.setValueAtTime(1.15, startTime);
  f2Gain.gain.setValueAtTime(0.9, startTime);

  // Amplitude envelope with crisp nasal attack
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.001, startTime);
  env.gain.linearRampToValueAtTime(level, startTime + 0.014);
  env.gain.setValueAtTime(level * 0.92, startTime + dur * 0.55);
  env.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

  sourceMix.connect(f1);
  sourceMix.connect(f2);
  f1.connect(f1Gain);
  f2.connect(f2Gain);
  f1Gain.connect(env);
  f2Gain.connect(env);
  env.connect(out);

  // Crisp initial "k-" bill-snap / breathy burst
  const breath = ctx.createBufferSource();
  breath.buffer = getNoiseBuffer(ctx);
  const breathFilter = ctx.createBiquadFilter();
  breathFilter.type = 'bandpass';
  breathFilter.frequency.setValueAtTime(2400 * pitchScale, startTime);
  breathFilter.Q.setValueAtTime(2.5, startTime);
  const breathGain = ctx.createGain();
  breathGain.gain.setValueAtTime(0.001, startTime);
  breathGain.gain.linearRampToValueAtTime(level * 0.45, startTime + 0.006);
  breathGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.035);

  breath.connect(breathFilter);
  breathFilter.connect(breathGain);
  breathGain.connect(out);

  osc1.start(startTime);
  osc2.start(startTime);
  raspLfo.start(startTime);
  breath.start(startTime, Math.random() * 0.5, 0.045);

  const stopTime = startTime + dur + 0.02;
  osc1.stop(stopTime);
  osc2.stop(stopTime);
  raspLfo.stop(stopTime);
}

export function playQuack(enabled: boolean, pitchScale?: number): void {
  if (!enabled) return;
  const graph = ensureAudioGraph();
  if (!graph) return;

  const { ctx, out } = graph;
  const now = ctx.currentTime;
  const basePitch = pitchScale ?? 0.86 + Math.random() * 0.3;

  // Classic double "quack-quack!"
  scheduleRealisticQuack(ctx, out, now, {
    pitchScale: basePitch,
    level: 0.44,
    duration: 0.145
  });
  scheduleRealisticQuack(ctx, out, now + 0.185, {
    pitchScale: basePitch * 0.95,
    level: 0.38,
    duration: 0.13
  });
}

export function playRaceStartQuackChorus(enabled: boolean, duckCount: number): void {
  if (!enabled || duckCount <= 0) return;
  const graph = ensureAudioGraph();
  if (!graph) return;

  const { ctx, out } = graph;
  const now = ctx.currentTime;

  // Every duck quacks "quack-quack!" at the start (capped at 14 overlapping voices so it stays punchy & clear)
  const voices = Math.min(duckCount, 14);
  const perDuckLevel = Math.max(0.2, Math.min(0.42, 1.35 / Math.sqrt(voices)));

  for (let i = 0; i < voices; i++) {
    const startOffset = 0.06 + (i / Math.max(1, voices)) * 0.72 + Math.random() * 0.08;
    const duckPitch = 0.8 + (i % 5) * 0.09 + Math.random() * 0.08;

    // First "quack"
    scheduleRealisticQuack(ctx, out, now + startOffset, {
      pitchScale: duckPitch,
      level: perDuckLevel,
      duration: 0.14 + Math.random() * 0.03
    });

    // Second "quack!"
    scheduleRealisticQuack(ctx, out, now + startOffset + 0.18 + Math.random() * 0.04, {
      pitchScale: duckPitch * 0.94,
      level: perDuckLevel * 0.9,
      duration: 0.125 + Math.random() * 0.03
    });
  }
}

export function playDuckFight(enabled: boolean, move: 'peck' | 'kick' | 'brawl'): void {
  if (!enabled) return;
  const graph = ensureAudioGraph();
  if (!graph) return;

  const { ctx, out } = graph;
  const now = ctx.currentTime;
  const noise = getNoiseBuffer(ctx);

  // 1. Sharp comic smack / kick impact
  const hitCount = move === 'brawl' ? 2 : 1;
  for (let i = 0; i < hitCount; i++) {
    const t = now + i * 0.22;

    // Punchy low thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(move === 'kick' ? 190 : 320, t);
    thud.frequency.exponentialRampToValueAtTime(55, t + 0.11);
    thudGain.gain.setValueAtTime(0.65, t);
    thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    thud.connect(thudGain);
    thudGain.connect(out);
    thud.start(t);
    thud.stop(t + 0.13);

    // Crisp slap / splash burst
    const slap = ctx.createBufferSource();
    slap.buffer = noise;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = 'bandpass';
    slapFilter.frequency.setValueAtTime(move === 'peck' ? 2600 : 1400, t);
    slapFilter.Q.setValueAtTime(1.1, t);
    const slapGain = ctx.createGain();
    slapGain.gain.setValueAtTime(0.001, t);
    slapGain.gain.linearRampToValueAtTime(0.45, t + 0.008);
    slapGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    slap.connect(slapFilter);
    slapFilter.connect(slapGain);
    slapGain.connect(out);
    slap.start(t, Math.random() * 0.5, 0.16);
  }

  // 2. Angry attacker quack + surprised victim squawk!
  scheduleRealisticQuack(ctx, out, now + 0.03, {
    pitchScale: 0.78,
    level: 0.48,
    duration: 0.16
  });
  scheduleRealisticQuack(ctx, out, now + 0.2, {
    pitchScale: 1.38,
    level: 0.45,
    duration: 0.2
  });
}

export function playWinFanfare(enabled: boolean): void {
  if (!enabled) return;
  const graph = ensureAudioGraph();
  if (!graph) return;

  const { ctx, out } = graph;
  const now = ctx.currentTime;

  // Big celebratory brass fanfare melody
  const fanfare: { freq: number; delay: number; dur: number }[] = [
    { freq: 523.25, delay: 0.0, dur: 0.14 },
    { freq: 659.25, delay: 0.11, dur: 0.14 },
    { freq: 783.99, delay: 0.22, dur: 0.14 },
    { freq: 1046.5, delay: 0.34, dur: 0.65 },
    { freq: 783.99, delay: 0.56, dur: 0.14 },
    { freq: 1046.5, delay: 0.7, dur: 0.9 }
  ];

  fanfare.forEach(({ freq, delay, dur }) => {
    const start = now + delay;
    triggerLead(ctx, out, start, freq, dur, 0.42);
    triggerLead(ctx, out, start, freq / 2, dur, 0.25);
  });

  // Celebratory chord hits
  triggerChordStab(ctx, out, now + 0.34, [523.25, 659.25, 783.99, 1046.5], 0.55);
  triggerChordStab(ctx, out, now + 0.7, [523.25, 659.25, 783.99, 1046.5], 0.95);

  const noise = getNoiseBuffer(ctx);

  // Rhythmic crowd hand-clapping (applause burst across ~2 seconds)
  const clapCount = 36;
  for (let i = 0; i < clapCount; i++) {
    const offset = (i / clapCount) * 1.85 + Math.random() * 0.05;
    const start = now + offset;
    const clapDur = 0.045 + Math.random() * 0.03;

    const src = ctx.createBufferSource();
    src.buffer = noise;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100 + Math.random() * 1300, start);
    filter.Q.setValueAtTime(1.4 + Math.random() * 0.8, start);

    const fadeEnv = i > clapCount - 8 ? (clapCount - i) / 8 : 1;
    const peak = (0.28 + Math.random() * 0.16) * fadeEnv;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, start + clapDur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    src.start(start, Math.random() * 0.8, clapDur + 0.02);
  }

  // Crowd cheering roar (layered vocal-formant noise swells across ~2 seconds)
  [
    { freq: 820, q: 0.9, peak: 0.48 },
    { freq: 1850, q: 1.1, peak: 0.38 }
  ].forEach(({ freq, q, peak }) => {
    const cheer = ctx.createBufferSource();
    cheer.buffer = noise;
    const cheerFilter = ctx.createBiquadFilter();
    cheerFilter.type = 'bandpass';
    cheerFilter.frequency.setValueAtTime(freq, now);
    cheerFilter.frequency.linearRampToValueAtTime(freq * 1.15, now + 0.6);
    cheerFilter.frequency.linearRampToValueAtTime(freq * 0.95, now + 2.0);
    cheerFilter.Q.setValueAtTime(q, now);

    const cheerGain = ctx.createGain();
    cheerGain.gain.setValueAtTime(0.001, now);
    cheerGain.gain.linearRampToValueAtTime(peak, now + 0.16);
    cheerGain.gain.setValueAtTime(peak * 0.92, now + 1.45);
    cheerGain.gain.exponentialRampToValueAtTime(0.001, now + 2.05);

    cheer.connect(cheerFilter);
    cheerFilter.connect(cheerGain);
    cheerGain.connect(out);
    cheer.start(now);
    cheer.stop(now + 2.1);
  });

  // Excited crowd "Whoo!" cheer sweeps
  [
    { delay: 0.12, f0: 440, f1: 790, dur: 0.42 },
    { delay: 0.42, f0: 520, f1: 930, dur: 0.46 },
    { delay: 0.85, f0: 480, f1: 860, dur: 0.44 }
  ].forEach(({ delay, f0, f1, dur }) => {
    const start = now + delay;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(f1, start + dur * 0.7);
    osc.frequency.exponentialRampToValueAtTime(f1 * 0.88, start + dur);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, start);
    filter.Q.setValueAtTime(2.0, start);

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.24, start + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  });
}

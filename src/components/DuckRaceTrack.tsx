import { useEffect, useRef, useState } from 'react';
import { playDuckFight, playQuack, playRaceStartQuackChorus, playStartHorn } from '../lib/sound';
import { Entry } from '../types';

interface DuckPalette {
  bodyTop: string;
  bodyBottom: string;
  head: string;
  wing: string;
  wingEdge: string;
  collar: string;
  beak: string;
}

const DUCK_PALETTES: DuckPalette[] = [
  // Classic Mallard (emerald head, warm taupe body)
  {
    bodyTop: '#d6c5b3',
    bodyBottom: '#8c6d53',
    head: '#0f766e',
    wing: '#9a7b5f',
    wingEdge: '#2563eb',
    collar: '#ef4444',
    beak: '#f59e0b'
  },
  // Golden Sunny Duck
  {
    bodyTop: '#fef08a',
    bodyBottom: '#eab308',
    head: '#fde047',
    wing: '#facc15',
    wingEdge: '#ca8a04',
    collar: '#3b82f6',
    beak: '#f97316'
  },
  // White Pekin Duck
  {
    bodyTop: '#ffffff',
    bodyBottom: '#cbd5e1',
    head: '#f8fafc',
    wing: '#e2e8f0',
    wingEdge: '#94a3b8',
    collar: '#10b981',
    beak: '#fb923c'
  },
  // Cinnamon Teal Duck
  {
    bodyTop: '#fdba74',
    bodyBottom: '#b45309',
    head: '#c2410c',
    wing: '#9a3412',
    wingEdge: '#38bdf8',
    collar: '#ec4899',
    beak: '#475569'
  },
  // Cream Buff Duck
  {
    bodyTop: '#fef3c7',
    bodyBottom: '#d97706',
    head: '#fde68a',
    wing: '#f59e0b',
    wingEdge: '#b45309',
    collar: '#8b5cf6',
    beak: '#ea580c'
  },
  // Mallard Hen (warm speckled brown)
  {
    bodyTop: '#e7d5be',
    bodyBottom: '#78563c',
    head: '#a88464',
    wing: '#8b6547',
    wingEdge: '#4f46e5',
    collar: '#06b6d4',
    beak: '#f59e0b'
  },
  // Bright Lemon Duck
  {
    bodyTop: '#fef9c3',
    bodyBottom: '#facc15',
    head: '#fef08a',
    wing: '#eab308',
    wingEdge: '#a16207',
    collar: '#f43f5e',
    beak: '#f97316'
  },
  // Silver Appleyard Duck
  {
    bodyTop: '#f1f5f9',
    bodyBottom: '#94a3b8',
    head: '#115e59',
    wing: '#64748b',
    wingEdge: '#0ea5e9',
    collar: '#f59e0b',
    beak: '#fbbf24'
  }
];

interface DuckSim {
  entry: Entry;
  index: number;
  yRatio: number;
  palette: DuckPalette;
  progress: number;
  prevProgress: number;
  speed: number; // instantaneous normalized speed
  finalTarget: number;
  phase1: number;
  phase2: number;
  freq1: number;
  freq2: number;
  amp1: number;
  amp2: number;
  bobOffset: number;
  driftPhase: number;
  quackUntil: number; // timestamp (ms) while beak is open quacking
  showQuackBubbleUntil: number;
}

interface SplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
}

interface WakeRing {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
}

type FightMove = 'peck' | 'kick' | 'brawl';

interface FeatherParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

interface FightEvent {
  attackerIdx: number;
  victimIdx: number;
  move: FightMove;
  triggerT: number;
  triggered: boolean;
  startMs: number;
  endMs: number;
  impactX: number;
  impactY: number;
}

interface DuckRaceTrackProps {
  entries: Entry[];
  racing: boolean;
  raceTrigger: number;
  targetIndex: number | null;
  raceDurationSec: number;
  soundEnabled: boolean;
  onRaceEnd: (winnerIndex: number) => void;
}

const CANVAS_W = 1200;
const CANVAS_H = 560;
const BANK_TOP = 68;
const BANK_BOTTOM = 60;
const START_X = 104;
const FINISH_X = CANVAS_W - 108;

export function DuckRaceTrack({
  entries,
  racing,
  raceTrigger,
  targetIndex,
  raceDurationSec,
  soundEnabled,
  onRaceEnd
}: DuckRaceTrackProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<number | null>(null);
  const idleAnimRef = useRef<number | null>(null);
  const ducksRef = useRef<DuckSim[]>([]);
  const splashesRef = useRef<SplashParticle[]>([]);
  const wakesRef = useRef<WakeRing[]>([]);
  const feathersRef = useRef<FeatherParticle[]>([]);
  const fightRef = useRef<FightEvent | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const onRaceEndRef = useRef(onRaceEnd);
  const [leaders, setLeaders] = useState<string[]>([]);
  const [racePct, setRacePct] = useState<number>(0);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(raceDurationSec);

  const safeDurationSec = Math.max(3, Math.min(60, Math.round(raceDurationSec || 10)));

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    onRaceEndRef.current = onRaceEnd;
  }, [onRaceEnd]);

  const buildIdleDucks = (items: Entry[]): DuckSim[] => {
    const count = items.length;
    return items.map((entry, i) => ({
      entry,
      index: i,
      yRatio: count === 1 ? 0.5 : (i + 0.5) / count,
      palette: DUCK_PALETTES[i % DUCK_PALETTES.length],
      progress: 0,
      prevProgress: 0,
      speed: 0,
      finalTarget: 0.9,
      phase1: Math.random() * Math.PI * 2,
      phase2: Math.random() * Math.PI * 2,
      freq1: 1.5 + Math.random() * 1.6,
      freq2: 3.0 + Math.random() * 2.4,
      amp1: 0.05 + Math.random() * 0.06,
      amp2: 0.02 + Math.random() * 0.04,
      bobOffset: Math.random() * Math.PI * 2,
      driftPhase: Math.random() * Math.PI * 2,
      quackUntil: 0,
      showQuackBubbleUntil: 0
    }));
  };

  const drawScene = (ducks: DuckSim[], nowMs: number, isRacing: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const timeSec = nowMs / 1000;
    const waterTop = BANK_TOP;
    const waterBottom = CANVAS_H - BANK_BOTTOM;
    const waterH = waterBottom - waterTop;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // ===== TOP RIVERBANK =====
    const topBankGrad = ctx.createLinearGradient(0, 0, 0, waterTop);
    topBankGrad.addColorStop(0, '#14532d');
    topBankGrad.addColorStop(0.7, '#16a34a');
    topBankGrad.addColorStop(1, '#22c55e');
    ctx.fillStyle = topBankGrad;
    ctx.fillRect(0, 0, CANVAS_W, waterTop);

    // Natural shoreline foliage & reeds on top bank
    for (let x = 20; x < CANVAS_W; x += 68) {
      ctx.fillStyle = x % 136 === 0 ? 'rgba(21, 128, 61, 0.7)' : 'rgba(22, 101, 52, 0.55)';
      ctx.beginPath();
      ctx.arc(x, waterTop - 10, 18 + (x % 9), Math.PI, 0);
      ctx.fill();
    }

    // Festive bunting flags on top bank
    const flagColors = ['#ef4444', '#fbbf24', '#3b82f6', '#ec4899', '#a855f7'];
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.lineTo(CANVAS_W, 14);
    ctx.stroke();
    for (let x = 18; x < CANVAS_W; x += 48) {
      ctx.fillStyle = flagColors[Math.floor(x / 48) % flagColors.length];
      ctx.beginPath();
      ctx.moveTo(x - 11, 14);
      ctx.lineTo(x + 11, 14);
      ctx.lineTo(x, 32);
      ctx.closePath();
      ctx.fill();
    }

    // Warm sandy/pebbled shoreline edge
    const shoreGradTop = ctx.createLinearGradient(0, waterTop - 9, 0, waterTop);
    shoreGradTop.addColorStop(0, '#d97706');
    shoreGradTop.addColorStop(1, '#fde68a');
    ctx.fillStyle = shoreGradTop;
    ctx.fillRect(0, waterTop - 8, CANVAS_W, 8);

    // ===== REALISTIC RIVER WATER =====
    const waterGrad = ctx.createLinearGradient(0, waterTop, 0, waterBottom);
    waterGrad.addColorStop(0, '#0369a1');
    waterGrad.addColorStop(0.25, '#0284c7');
    waterGrad.addColorStop(0.55, '#0ea5e9');
    waterGrad.addColorStop(0.85, '#0284c7');
    waterGrad.addColorStop(1, '#075985');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, waterTop, CANVAS_W, waterH);

    // Soft shoreline water foam
    ctx.fillStyle = 'rgba(224, 242, 254, 0.25)';
    ctx.fillRect(0, waterTop, CANVAS_W, 5);
    ctx.fillRect(0, waterBottom - 5, CANVAS_W, 5);

    // Sunlight caustic shimmer bands drifting downstream
    const shimmerSpeed = isRacing ? 115 : 32;
    const shimmerShift = (timeSec * shimmerSpeed) % 180;
    for (let band = 0; band < 7; band++) {
      const y = waterTop + 26 + band * (waterH / 7);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.08)';
      for (let x = -180; x < CANVAS_W + 180; x += 180) {
        const sx = x - shimmerShift + (band % 2) * 90;
        const w = 75 + Math.sin(timeSec * 2 + band + x * 0.01) * 18;
        ctx.beginPath();
        ctx.ellipse(sx, y, w, 7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Animated flowing river current streaks
    const waveSpeed = isRacing ? 190 : 52;
    const waveShift = (timeSec * waveSpeed) % 110;
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.24)';
    ctx.lineWidth = 2;
    for (let row = 0; row < 12; row++) {
      const y = waterTop + 18 + row * (waterH / 12);
      for (let x = -110; x < CANVAS_W + 110; x += 110) {
        const wx = x - waveShift + (row % 2) * 55;
        ctx.beginPath();
        ctx.moveTo(wx, y);
        ctx.quadraticCurveTo(wx + 24, y - 5, wx + 48, y);
        ctx.stroke();
      }
    }

    // Subtle lane guides when <= 14 ducks
    if (ducks.length > 1 && ducks.length <= 14) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.setLineDash([12, 12]);
      ctx.lineWidth = 1.5;
      for (let i = 1; i < ducks.length; i++) {
        const ly = waterTop + (i / ducks.length) * waterH;
        ctx.beginPath();
        ctx.moveTo(START_X - 24, ly);
        ctx.lineTo(FINISH_X + 24, ly);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // ===== BOTTOM RIVERBANK =====
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(0, waterBottom, CANVAS_W, 7);
    const botBankGrad = ctx.createLinearGradient(0, waterBottom + 7, 0, CANVAS_H);
    botBankGrad.addColorStop(0, '#22c55e');
    botBankGrad.addColorStop(0.5, '#16a34a');
    botBankGrad.addColorStop(1, '#14532d');
    ctx.fillStyle = botBankGrad;
    ctx.fillRect(0, waterBottom + 7, CANVAS_W, BANK_BOTTOM - 7);

    // Small reeds along bottom bank
    for (let x = 44; x < CANVAS_W; x += 84) {
      ctx.fillStyle = 'rgba(21, 128, 61, 0.65)';
      ctx.beginPath();
      ctx.arc(x, waterBottom + 16, 15 + (x % 7), 0, Math.PI);
      ctx.fill();
    }

    // ===== START LINE =====
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(START_X, waterTop);
    ctx.lineTo(START_X, waterBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    // Floating red/white start buoys
    for (let by = waterTop + 24; by < waterBottom - 16; by += 64) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(START_X, by + Math.sin(timeSec * 4 + by) * 2, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(START_X, by + Math.sin(timeSec * 4 + by) * 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(START_X - 38, waterTop - 35, 76, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START', START_X, waterTop - 23);

    // ===== CHECKERED FINISH LINE =====
    const checkerSize = 14;
    const cols = 2;
    const rows = Math.ceil(waterH / checkerSize);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#0f172a';
        const cy = waterTop + r * checkerSize;
        const ch = Math.min(checkerSize, waterBottom - cy);
        ctx.fillRect(FINISH_X + c * checkerSize, cy, checkerSize, ch);
      }
    }

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.roundRect(FINISH_X - 24, waterTop - 36, 82, 25, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    ctx.fillText('🏁 FINISH', FINISH_X + 17, waterTop - 23);

    // ===== UPDATE & DRAW EXPANDING WAKE RINGS =====
    const wakes = wakesRef.current;
    for (let i = wakes.length - 1; i >= 0; i--) {
      const w = wakes[i];
      w.x -= isRacing ? 1.8 : 0.5;
      w.rx += 0.9;
      w.ry += 0.32;
      w.alpha -= 0.022;
      if (w.alpha <= 0) {
        wakes.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(224, 242, 254, ${w.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(w.x, w.y, w.rx, w.ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (ducks.length === 0) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath();
      ctx.roundRect(CANVAS_W / 2 - 190, CANVAS_H / 2 - 36, 380, 72, 14);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No ducks in the river yet!', CANVAS_W / 2, CANVAS_H / 2);
      return;
    }

    const count = ducks.length;
    const scale =
      count <= 6 ? 1.18 : count <= 12 ? 0.95 : count <= 24 ? 0.74 : count <= 50 ? 0.58 : 0.45;
    const padY = Math.max(28, 36 * scale);

    const sortedDucks = [...ducks].sort((a, b) => a.yRatio - b.yRatio);

    let leaderIndex = -1;
    let bestProg = -1;
    if (isRacing) {
      for (const d of ducks) {
        if (d.progress > bestProg) {
          bestProg = d.progress;
          leaderIndex = d.index;
        }
      }
    }

    const activeFight =
      isRacing &&
      fightRef.current &&
      fightRef.current.triggered &&
      nowMs >= fightRef.current.startMs &&
      nowMs <= fightRef.current.endMs
        ? fightRef.current
        : null;
    const fightProgress = activeFight
      ? Math.max(0, Math.min(1, (nowMs - activeFight.startMs) / (activeFight.endMs - activeFight.startMs)))
      : 0;
    const fightPulse = activeFight ? Math.sin(fightProgress * Math.PI) : 0;

    sortedDucks.forEach((duck) => {
      const speedFactor = isRacing ? Math.min(2.2, Math.max(0.55, duck.speed * 14)) : 0.25;
      const isAttacker = activeFight?.attackerIdx === duck.index;
      const isVictim = activeFight?.victimIdx === duck.index;

      // Swerve attacker toward adjacent victim during fight, and knock victim sideways
      let fightYOffset = 0;
      let fightXOffset = 0;
      if (activeFight && (isAttacker || isVictim)) {
        const attackerDuck = ducks[activeFight.attackerIdx];
        const victimDuck = ducks[activeFight.victimIdx];
        const dirToVictim =
          attackerDuck && victimDuck ? Math.sign(victimDuck.yRatio - attackerDuck.yRatio) || 1 : 1;
        const laneGapPx = Math.min(44, (waterH - padY * 2) / Math.max(2, count));
        if (isAttacker) {
          fightYOffset = dirToVictim * laneGapPx * 0.58 * fightPulse;
          if (activeFight.move === 'peck' || activeFight.move === 'brawl') {
            fightXOffset = Math.sin(fightProgress * Math.PI * 4) * 7 * scale;
          }
        } else if (isVictim) {
          fightYOffset = dirToVictim * laneGapPx * 0.35 * fightPulse;
          fightXOffset = -10 * scale * fightPulse;
        }
      }

      const x = START_X + duck.progress * (FINISH_X - START_X) + fightXOffset;
      const baseY = waterTop + padY + duck.yRatio * (waterH - padY * 2);
      const laneDrift = isRacing
        ? Math.sin(timeSec * 1.4 + duck.driftPhase) * Math.min(6, (waterH / Math.max(4, count)) * 0.14)
        : 0;
      const bob =
        Math.sin(timeSec * (isRacing ? 3.6 : 2.6) + duck.bobOffset) *
        (isRacing ? 1.5 : 1.8);
      const y = baseY + laneDrift + bob + fightYOffset;

      // Smooth streamlined glide when swimming fast + fight lunge/knockback spin
      const fightTilt = isAttacker
        ? (activeFight?.move === 'kick' ? -0.22 : 0.24) * fightPulse
        : isVictim
        ? Math.sin(fightProgress * Math.PI * 5) * 0.38 * fightPulse
        : 0;
      const pitchTilt =
        (isRacing ? Math.min(0.08, speedFactor * 0.035) : 0) +
        Math.cos(timeSec * (isRacing ? 3.0 : 2.2) + duck.bobOffset) * 0.025 +
        fightTilt;

      const isQuacking = nowMs < duck.quackUntil || isAttacker || isVictim;
      const showQuackBubble = nowMs < duck.showQuackBubbleUntil && !isAttacker && !isVictim;

      // Spawn realistic wake rings & water splash droplets while swimming
      if (isRacing) {
        if (Math.random() < 0.28 * speedFactor && wakesRef.current.length < 110) {
          wakesRef.current.push({
            x: x - 14 * scale,
            y: y + 11 * scale,
            rx: 8 * scale,
            ry: 3.5 * scale,
            alpha: 0.45
          });
        }
        if (Math.random() < 0.45 * speedFactor && splashesRef.current.length < 180) {
          splashesRef.current.push({
            x: x - (16 + Math.random() * 10) * scale,
            y: y + (8 + Math.random() * 5) * scale,
            vx: -(1.4 + Math.random() * 2.4) * speedFactor,
            vy: -(1.6 + Math.random() * 2.6),
            size: (2 + Math.random() * 2.4) * scale,
            alpha: 0.85,
            life: 0,
            maxLife: 18 + Math.random() * 14
          });
        }

        // V-shaped foamy bow wake behind duck
        ctx.save();
        const wakeLen = (32 + speedFactor * 24) * scale;
        const wakeGrad = ctx.createLinearGradient(x - 10 * scale, y, x - wakeLen, y);
        wakeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
        wakeGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
        ctx.strokeStyle = wakeGrad;
        ctx.lineWidth = Math.max(1.8, 3.2 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - 12 * scale, y + 9 * scale);
        ctx.quadraticCurveTo(x - wakeLen * 0.5, y + 4 * scale, x - wakeLen, y - 3 * scale);
        ctx.moveTo(x - 12 * scale, y + 13 * scale);
        ctx.quadraticCurveTo(x - wakeLen * 0.5, y + 18 * scale, x - wakeLen, y + 23 * scale);
        ctx.stroke();
        ctx.restore();
      }

      // ===== DRAW REALISTIC SWIMMING DUCK =====
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(pitchTilt);
      ctx.scale(scale, scale);

      // Soft underwater reflection / shadow
      ctx.fillStyle = 'rgba(7, 89, 133, 0.48)';
      ctx.beginPath();
      ctx.ellipse(-1, 14, 24, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Animated kicking webbed feet beneath waterline (steady underwater paddling; big kick during fight)
      const kickCycle = timeSec * (isRacing ? 10.5 : 3.5) + duck.bobOffset;
      const foot1X = -10 + Math.sin(kickCycle) * 7;
      const foot2X = -13 + Math.sin(kickCycle + Math.PI) * 7;
      ctx.fillStyle = 'rgba(249, 115, 22, 0.65)';
      ctx.beginPath();
      ctx.ellipse(foot1X, 15, 6, 2.8, 0.25, 0, Math.PI * 2);
      ctx.ellipse(foot2X, 16.5, 5.5, 2.5, -0.15, 0, Math.PI * 2);
      ctx.fill();

      if (isAttacker && (activeFight?.move === 'kick' || activeFight?.move === 'brawl')) {
        const kickThrust = Math.abs(Math.sin(fightProgress * Math.PI * 4));
        ctx.save();
        ctx.strokeStyle = '#ea580c';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-4, 12);
        ctx.lineTo(-18 - kickThrust * 13, 17 + kickThrust * 5);
        ctx.stroke();
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.ellipse(-20 - kickThrust * 14, 18 + kickThrust * 5, 7.5, 3.8, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Feathered upturned tail
      ctx.fillStyle = duck.palette.bodyBottom;
      ctx.beginPath();
      ctx.moveTo(-16, 3);
      ctx.quadraticCurveTo(-26, -3, -29, -9);
      ctx.quadraticCurveTo(-23, 2, -21, 9);
      ctx.closePath();
      ctx.fill();

      // Contoured swimming body with 3D lighting gradient
      const bodyGrad = ctx.createLinearGradient(0, -8, 0, 15);
      bodyGrad.addColorStop(0, duck.palette.bodyTop);
      bodyGrad.addColorStop(1, duck.palette.bodyBottom);
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-21, 5);
      ctx.bezierCurveTo(-20, -6, -4, -9, 12, -3);
      ctx.bezierCurveTo(22, 1, 21, 12, 10, 14);
      ctx.bezierCurveTo(-4, 16, -19, 14, -21, 5);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.stroke();

      // Relaxed tucked wing with gentle gliding motion
      const wingFlap = isRacing
        ? Math.sin(timeSec * 4.5 + duck.bobOffset) * 0.06
        : Math.sin(timeSec * 2.2 + duck.bobOffset) * 0.03;
      ctx.save();
      ctx.translate(-3, 2);
      ctx.rotate(-0.1 + wingFlap);
      ctx.fillStyle = duck.palette.wing;
      ctx.beginPath();
      ctx.ellipse(-2, 2, 13, 6.8, -0.12, 0, Math.PI * 2);
      ctx.fill();
      // Speculum / iridescent wing stripe
      ctx.fillStyle = duck.palette.wingEdge;
      ctx.beginPath();
      ctx.ellipse(-7, 3.5, 6.5, 2.2, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Curved neck connecting body to head
      ctx.fillStyle = duck.palette.head;
      ctx.beginPath();
      ctx.moveTo(6, -1);
      ctx.quadraticCurveTo(9, -12, 14, -13);
      ctx.quadraticCurveTo(20, -10, 16, 1);
      ctx.closePath();
      ctx.fill();

      // Racing collar band around neck
      ctx.strokeStyle = duck.palette.collar;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(7.5, -2.5);
      ctx.quadraticCurveTo(12.5, -0.5, 16.5, -3);
      ctx.stroke();

      // Rounded duck head
      ctx.fillStyle = duck.palette.head;
      ctx.beginPath();
      ctx.ellipse(14.5, -13, 9.5, 8.2, -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.3)';
      ctx.stroke();

      // Hinged Upper & Lower Beak (opens wide when quacking!)
      const beakOpen = isQuacking
        ? 0.28 + Math.abs(Math.sin(timeSec * 28)) * 0.2
        : 0.0;

      // Upper bill
      ctx.save();
      ctx.translate(22, -13.5);
      ctx.rotate(-beakOpen);
      ctx.fillStyle = duck.palette.beak;
      ctx.beginPath();
      ctx.moveTo(0, -2.6);
      ctx.quadraticCurveTo(8, -3.2, 13, -0.5);
      ctx.quadraticCurveTo(8, 1.2, 0, 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();

      // Lower bill
      ctx.save();
      ctx.translate(22, -12.5);
      ctx.rotate(beakOpen * 1.15);
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.moveTo(0, -0.5);
      ctx.quadraticCurveTo(7, 0, 11.5, 1.2);
      ctx.quadraticCurveTo(6, 3.0, 0, 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Glossy realistic eye (angry brow when attacking, dizzy X eye when hit!)
      if (isVictim) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(15.6, -16.6);
        ctx.lineTo(19.4, -12.8);
        ctx.moveTo(19.4, -16.6);
        ctx.lineTo(15.6, -12.8);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(17.5, -14.8, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(18.2, -15.5, 0.85, 0, Math.PI * 2);
        ctx.fill();
        if (isAttacker) {
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.9;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(14.5, -18.2);
          ctx.lineTo(20.2, -16.4);
          ctx.stroke();
        }
      }

      // Subtle foam waterline across the duck's chest
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-18, 12.5);
      ctx.quadraticCurveTo(0, 15.5, 18, 11.5);
      ctx.stroke();

      // ===== PLUSH SANTA HAT =====
      const pomBounce = Math.sin(timeSec * (isRacing ? 5.2 : 3.2) + duck.bobOffset) * (isRacing ? 0.9 : 0.6);
      const hatGrad = ctx.createLinearGradient(2, -33, 22, -16);
      hatGrad.addColorStop(0, '#dc2626');
      hatGrad.addColorStop(0.45, '#ef4444');
      hatGrad.addColorStop(1, '#991b1b');

      // Drooping red velvet hat body & tail
      ctx.fillStyle = hatGrad;
      ctx.beginPath();
      ctx.moveTo(6, -18.5);
      ctx.bezierCurveTo(6.5, -28.5, 11, -33.5, 15.5, -31.5);
      ctx.bezierCurveTo(20, -29.5, 22.5, -24, 23, -19);
      ctx.closePath();
      ctx.fill();

      // Drooping tail curving down to the left
      ctx.fillStyle = '#b91c1c';
      ctx.beginPath();
      ctx.moveTo(13, -31.8);
      ctx.bezierCurveTo(6.5, -33, 1.5, -27.5, 0.5, -20.5 + pomBounce);
      ctx.lineTo(4.8, -19.5 + pomBounce);
      ctx.bezierCurveTo(6, -24.5, 8.5, -27.5, 11.5, -27);
      ctx.closePath();
      ctx.fill();

      // Soft highlight crease on velvet crown
      ctx.strokeStyle = 'rgba(254, 202, 202, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(11, -28.5);
      ctx.quadraticCurveTo(15.5, -28.5, 18.5, -22.5);
      ctx.stroke();

      // Fluffy white pom-pom at the tip
      const pomX = 1.5;
      const pomY = -19.2 + pomBounce;
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(pomX, pomY + 0.7, 4.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      [
        [0, 0, 3.4],
        [-2.0, -0.8, 2.2],
        [2.0, -0.6, 2.1],
        [0.3, -2.1, 2.1],
        [-0.8, 1.6, 2.0],
        [1.4, 1.4, 2.0]
      ].forEach(([dx, dy, r]) => {
        ctx.beginPath();
        ctx.arc(pomX + dx, pomY + dy, r, 0, Math.PI * 2);
        ctx.fill();
      });

      // Fluffy white plush fur brim across forehead
      const brimPuffs: [number, number, number][] = [
        [6.8, -18.3, 3.1],
        [9.8, -19.3, 3.4],
        [13.4, -19.8, 3.6],
        [17.0, -19.6, 3.5],
        [20.4, -19.0, 3.2],
        [23.0, -18.1, 2.7]
      ];
      // Soft under-shadow for plush depth
      ctx.fillStyle = '#cbd5e1';
      brimPuffs.forEach(([px, py, pr]) => {
        ctx.beginPath();
        ctx.arc(px, py + 1.0, pr, 0, Math.PI * 2);
        ctx.fill();
      });
      // Bright white top fur puffs
      ctx.fillStyle = '#ffffff';
      brimPuffs.forEach(([px, py, pr]) => {
        ctx.beginPath();
        ctx.arc(px, py, pr * 0.94, 0, Math.PI * 2);
        ctx.fill();
      });

      // 1st-place crown perched above the Santa hat during race
      if (isRacing && duck.index === leaderIndex) {
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(9, -32.5);
        ctx.lineTo(10.5, -39.5);
        ctx.lineTo(14.5, -35);
        ctx.lineTo(18.5, -39.5);
        ctx.lineTo(20, -32.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();

      // Fight action comic bubbles ("PECK!", "KICK!", "POW!", "OUCH!")
      if (isAttacker && activeFight) {
        const actionText =
          activeFight.move === 'peck'
            ? 'PECK!'
            : activeFight.move === 'kick'
            ? 'KICK!'
            : 'POW! 🥊';
        const bx = x + 32 * scale;
        const by = y - 24 * scale;
        ctx.save();
        ctx.fillStyle = '#ef4444';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx - 28, by - 11, 58, 20, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 10.5px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(actionText, bx + 1, by - 0.5);
        ctx.restore();
      } else if (isVictim) {
        const bx = x - 26 * scale;
        const by = y - 24 * scale;
        ctx.save();
        ctx.fillStyle = '#fef08a';
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(bx - 24, by - 11, 50, 20, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#991b1b';
        ctx.font = '900 10px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('OUCH!', bx + 1, by - 0.5);
        ctx.restore();
      } else if (showQuackBubble && count <= 24) {
        const bx = x + 30 * scale;
        const by = y - 22 * scale;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 251, 235, 0.96)';
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(bx - 24, by - 10, 50, 18, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#b45309';
        ctx.font = '800 10px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('QUACK!', bx + 1, by - 0.5);
        ctx.restore();
      }

      // Participant Name Pill
      const showLabel = count <= 30 || duck.index === leaderIndex;
      if (showLabel) {
        const fontSize = count <= 10 ? 14 : count <= 18 ? 12 : 11;
        ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
        const maxChars = count <= 12 ? 15 : 11;
        const label =
          duck.entry.name.length > maxChars
            ? `${duck.entry.name.slice(0, maxChars - 1)}…`
            : duck.entry.name;
        const textW = ctx.measureText(label).width;
        const pillW = textW + 14;
        const pillH = fontSize + 8;
        const pillX = Math.max(8, Math.min(CANVAS_W - pillW - 8, x - pillW / 2));
        const pillY = y - 41 * scale - pillH;

        ctx.fillStyle =
          isRacing && duck.index === leaderIndex
            ? 'rgba(245, 158, 11, 0.96)'
            : 'rgba(15, 23, 42, 0.84)';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 6);
        ctx.fill();

        ctx.fillStyle = isRacing && duck.index === leaderIndex ? '#0f172a' : '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
      }
    });

    // ===== DRAW COMIC IMPACT STARBURST DURING FIGHT =====
    if (activeFight && fightProgress < 0.75) {
      const burstScale = Math.sin((fightProgress / 0.75) * Math.PI);
      const spikes = 9;
      const outerR = (16 + burstScale * 14) * scale;
      const innerR = outerR * 0.48;
      ctx.save();
      ctx.translate(activeFight.impactX, activeFight.impactY);
      ctx.rotate(timeSec * 5);
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let s = 0; s < spikes * 2; s++) {
        const r = s % 2 === 0 ? outerR : innerR;
        const angle = (s * Math.PI) / spikes;
        const sx = Math.cos(angle) * r;
        const sy = Math.sin(angle) * r;
        if (s === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // ===== UPDATE & DRAW FLYING FEATHERS =====
    const feathers = feathersRef.current;
    for (let i = feathers.length - 1; i >= 0; i--) {
      const f = feathers[i];
      f.x += f.vx;
      f.y += f.vy;
      f.vx *= 0.96;
      f.vy += 0.055; // Gentle floating flutter
      f.rot += f.vRot;
      f.life += 1;
      const alpha = Math.max(0, 1 - f.life / f.maxLife);
      if (f.life >= f.maxLife || alpha <= 0) {
        feathers.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.fillStyle = f.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, f.size, f.size * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ===== UPDATE & DRAW SPLASH DROPLETS =====
    const splashes = splashesRef.current;
    for (let i = splashes.length - 1; i >= 0; i--) {
      const p = splashes[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.16; // Gravity arc back to water
      p.life += 1;
      const alpha = p.alpha * (1 - p.life / p.maxLife);
      if (p.life >= p.maxLife || alpha <= 0) {
        splashes.splice(i, 1);
        continue;
      }
      ctx.fillStyle = `rgba(240, 249, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  // Idle gentle bobbing loop when not racing
  useEffect(() => {
    if (racing) return;
    ducksRef.current = buildIdleDucks(entries);
    splashesRef.current = [];
    wakesRef.current = [];
    feathersRef.current = [];
    fightRef.current = null;
    setLeaders([]);
    setRacePct(0);
    setTimeLeftSec(safeDurationSec);

    let running = true;
    const renderIdle = (now: number) => {
      if (!running) return;
      drawScene(ducksRef.current, now, false);
      idleAnimRef.current = requestAnimationFrame(renderIdle);
    };
    idleAnimRef.current = requestAnimationFrame(renderIdle);

    return () => {
      running = false;
      if (idleAnimRef.current !== null) {
        cancelAnimationFrame(idleAnimRef.current);
      }
    };
  }, [entries, racing, safeDurationSec]);

  // Run race animation when raceTrigger increments
  useEffect(() => {
    if (raceTrigger === 0 || targetIndex === null || entries.length === 0) return;

    const safeWinnerIdx = Math.max(0, Math.min(entries.length - 1, targetIndex));
    const ducks = buildIdleDucks(entries);
    splashesRef.current = [];
    wakesRef.current = [];
    feathersRef.current = [];
    fightRef.current = null;

    // Randomly decide (~50% chance) whether the winning duck fights/pecks/kicks the duck next to it near the finish
    const neighbors = [safeWinnerIdx - 1, safeWinnerIdx + 1].filter(
      (idx) => idx >= 0 && idx < ducks.length
    );
    const shouldFight = neighbors.length > 0 && Math.random() < 0.5;
    const victimIdx = shouldFight
      ? neighbors[Math.floor(Math.random() * neighbors.length)]
      : -1;

    if (shouldFight && victimIdx !== -1) {
      const moves: FightMove[] = ['peck', 'kick', 'brawl'];
      fightRef.current = {
        attackerIdx: safeWinnerIdx,
        victimIdx,
        move: moves[Math.floor(Math.random() * moves.length)],
        triggerT: 0.72 + Math.random() * 0.11,
        triggered: false,
        startMs: 0,
        endMs: 0,
        impactX: 0,
        impactY: 0
      };
    }

    const otherIndices = ducks.map((d) => d.index).filter((idx) => idx !== safeWinnerIdx);
    const runnerUpIdx =
      shouldFight && victimIdx !== -1
        ? victimIdx
        : otherIndices.length > 0
        ? otherIndices[Math.floor(Math.random() * otherIndices.length)]
        : -1;

    const startTime = performance.now();

    // Every duck opens its beak & quacks at the start line!
    ducks.forEach((d, idx) => {
      if (d.index === safeWinnerIdx) {
        d.finalTarget = 1.0;
      } else if (d.index === runnerUpIdx) {
        d.finalTarget = 0.945 + Math.random() * 0.03; // Photo finish!
      } else {
        d.finalTarget = 0.72 + Math.random() * 0.21;
      }
      const staggerMs = (idx / Math.max(1, ducks.length)) * 650;
      d.quackUntil = startTime + staggerMs + 520;
      d.showQuackBubbleUntil = startTime + staggerMs + 680;
    });

    ducksRef.current = ducks;
    playStartHorn(soundEnabledRef.current);
    playRaceStartQuackChorus(soundEnabledRef.current, ducks.length);

    const raceDurationMs = safeDurationSec * 1000;
    let lastFrameTime = startTime;
    let lastHudUpdate = 0;
    let lastQuackTime = startTime + 1300;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const dtSec = Math.max(0.008, (now - lastFrameTime) / 1000);
      lastFrameTime = now;
      const t = Math.min(1, elapsed / raceDurationMs);

      const fight = fightRef.current;

      ducks.forEach((d) => {
        d.prevProgress = d.progress;
        const easedBase = t < 0.5 ? 2 * t * t * 0.5 + t * 0.5 : t;
        const envelope = Math.sin(t * Math.PI);
        const surge =
          envelope *
          (Math.sin(t * Math.PI * d.freq1 + d.phase1) * d.amp1 +
            Math.sin(t * Math.PI * d.freq2 + d.phase2) * d.amp2);

        let prog: number;
        if (d.index === safeWinnerIdx) {
          const lateBoost = Math.pow(t, 3.2) * 0.14;
          const packPace = easedBase * 0.86 + lateBoost + surge * (1 - t * 0.65);
          prog = t >= 0.985 ? 1.0 : Math.min(0.996, Math.max(0, packPace));
          if (t === 1) prog = 1.0;
        } else {
          prog = easedBase * d.finalTarget + surge;
          // If this duck is the fight victim, knock it back slightly after impact
          if (fight && fight.triggered && d.index === fight.victimIdx) {
            const sinceHit = Math.max(0, (now - fight.startMs) / 950);
            const knockback = Math.min(1, sinceHit) * 0.045;
            prog -= knockback;
          }
          const cap = Math.min(d.finalTarget, 0.978);
          prog = Math.min(cap, Math.max(0, prog));
        }

        d.progress = prog;
        const instantSpeed = Math.max(0, (d.progress - d.prevProgress) / dtSec);
        d.speed = d.speed * 0.8 + instantSpeed * 0.2;
      });

      // Trigger the random final-stretch fight when the winning duck nears the finish
      if (fight && !fight.triggered && t >= fight.triggerT) {
        fight.triggered = true;
        fight.startMs = now;
        fight.endMs = now + 950;

        const attacker = ducks[fight.attackerIdx];
        const victim = ducks[fight.victimIdx];
        const waterH = CANVAS_H - BANK_TOP - BANK_BOTTOM;
        const count = ducks.length;
        const scale =
          count <= 6 ? 1.18 : count <= 12 ? 0.95 : count <= 24 ? 0.74 : count <= 50 ? 0.58 : 0.45;
        const padY = Math.max(28, 36 * scale);

        if (attacker && victim) {
          const ax = START_X + attacker.progress * (FINISH_X - START_X);
          const vx = START_X + victim.progress * (FINISH_X - START_X);
          const ay = BANK_TOP + padY + attacker.yRatio * (waterH - padY * 2);
          const vy = BANK_TOP + padY + victim.yRatio * (waterH - padY * 2);
          fight.impactX = (ax + vx) / 2 + 8 * scale;
          fight.impactY = (ay + vy) / 2;

          // Burst of flying feathers + big water splash at impact
          for (let f = 0; f < 14; f++) {
            const angle = Math.random() * Math.PI * 2;
            const spd = 1.6 + Math.random() * 3.4;
            feathersRef.current.push({
              x: fight.impactX,
              y: fight.impactY,
              vx: Math.cos(angle) * spd,
              vy: Math.sin(angle) * spd - 1.8,
              rot: Math.random() * Math.PI * 2,
              vRot: (Math.random() - 0.5) * 0.28,
              color: f % 2 === 0 ? victim.palette.bodyTop : victim.palette.wing,
              size: (4.5 + Math.random() * 3.5) * scale,
              life: 0,
              maxLife: 34 + Math.random() * 22
            });
          }
          for (let s = 0; s < 18; s++) {
            splashesRef.current.push({
              x: fight.impactX,
              y: fight.impactY + 6 * scale,
              vx: (Math.random() - 0.5) * 5.2,
              vy: -(2.2 + Math.random() * 3.6),
              size: (2.4 + Math.random() * 2.8) * scale,
              alpha: 0.92,
              life: 0,
              maxLife: 20 + Math.random() * 14
            });
          }
        }

        playDuckFight(soundEnabledRef.current, fight.move);
      }

      drawScene(ducks, now, true);

      // Lively mid-race "quack-quack!" from a surging duck
      if (now - lastQuackTime > 1100 + Math.random() * 850 && t < 0.92) {
        const quacker = ducks[Math.floor(Math.random() * ducks.length)];
        if (quacker) {
          quacker.quackUntil = now + 420;
          quacker.showQuackBubbleUntil = now + 540;
          playQuack(soundEnabledRef.current, 0.84 + (quacker.index % 5) * 0.08);
        }
        lastQuackTime = now;
      }

      // Update live top-3 HUD ~6 times per second
      if (now - lastHudUpdate > 160 || t === 1) {
        lastHudUpdate = now;
        const top3 = [...ducks]
          .sort((a, b) => b.progress - a.progress)
          .slice(0, 3)
          .map((d) => d.entry.name);
        setLeaders(top3);
        setRacePct(Math.round(t * 100));
        setTimeLeftSec(Math.max(0, (raceDurationMs - elapsed) / 1000));
      }

      if (t < 1) {
        animRef.current = requestAnimationFrame(step);
      } else {
        animRef.current = null;
        onRaceEndRef.current(safeWinnerIdx);
      }
    };

    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
    }
    animRef.current = requestAnimationFrame(step);

    return () => {
      if (animRef.current !== null) {
        cancelAnimationFrame(animRef.current);
      }
    };
    // Intentionally trigger only on raceTrigger change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceTrigger]);

  return (
    <div className="race-stage-wrapper">
      <div className="race-hud">
        <div className="hud-leaders">
          <span className="hud-label">
            {racing ? 'LIVE LEADERS:' : 'READY AT THE STARTING LINE'}
          </span>
          {racing && leaders.length > 0 ? (
            <div className="hud-pills">
              {leaders.map((name, idx) => (
                <span key={`${name}-${idx}`} className={`leader-pill rank-${idx + 1}`}>
                  {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'} {name}
                </span>
              ))}
            </div>
          ) : (
            <span className="hud-ready-count">🦆 {entries.length} ducks lined up</span>
          )}
        </div>
        {racing ? (
          <span className="hud-progress">
            ⏱ {timeLeftSec.toFixed(1)}s · {racePct}%
          </span>
        ) : (
          <span className="hud-progress">⏱ {safeDurationSec}s race</span>
        )}
      </div>

      <div className="race-canvas-frame">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className={`race-canvas ${racing ? 'is-racing' : ''}`}
        />
      </div>
    </div>
  );
}

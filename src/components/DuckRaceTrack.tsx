import { useEffect, useRef, useState } from 'react';
import { playQuack, playStartHorn } from '../lib/sound';
import { Entry } from '../types';

const DUCK_PALETTES = [
  { body: '#fde047', wing: '#facc15', hat: '#ef4444' },
  { body: '#fef08a', wing: '#eab308', hat: '#3b82f6' },
  { body: '#fde047', wing: '#f59e0b', hat: '#10b981' },
  { body: '#fef08a', wing: '#facc15', hat: '#ec4899' },
  { body: '#fde047', wing: '#eab308', hat: '#8b5cf6' },
  { body: '#fef08a', wing: '#f59e0b', hat: '#06b6d4' },
  { body: '#fde047', wing: '#facc15', hat: '#f97316' },
  { body: '#fef08a', wing: '#eab308', hat: '#14b8a6' }
];

interface DuckSim {
  entry: Entry;
  index: number;
  yRatio: number;
  palette: (typeof DUCK_PALETTES)[number];
  progress: number; // 0 = start line, 1 = finish line
  finalTarget: number;
  phase1: number;
  phase2: number;
  freq1: number;
  freq2: number;
  amp1: number;
  amp2: number;
  bobOffset: number;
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
const BANK_TOP = 64;
const BANK_BOTTOM = 58;
const START_X = 96;
const FINISH_X = CANVAS_W - 104;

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
      finalTarget: 0.9,
      phase1: Math.random() * Math.PI * 2,
      phase2: Math.random() * Math.PI * 2,
      freq1: 1.4 + Math.random() * 1.4,
      freq2: 2.8 + Math.random() * 2.2,
      amp1: 0.05 + Math.random() * 0.06,
      amp2: 0.02 + Math.random() * 0.04,
      bobOffset: Math.random() * Math.PI * 2
    }));
  };

  const drawScene = (ducks: DuckSim[], timeSec: number, isRacing: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const waterTop = BANK_TOP;
    const waterBottom = CANVAS_H - BANK_BOTTOM;
    const waterH = waterBottom - waterTop;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Top grassy riverbank
    const topBankGrad = ctx.createLinearGradient(0, 0, 0, waterTop);
    topBankGrad.addColorStop(0, '#15803d');
    topBankGrad.addColorStop(1, '#22c55e');
    ctx.fillStyle = topBankGrad;
    ctx.fillRect(0, 0, CANVAS_W, waterTop);

    // Festive bunting flags on top bank
    const flagColors = ['#ef4444', '#fbbf24', '#3b82f6', '#ec4899', '#a855f7'];
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.lineTo(CANVAS_W, 14);
    ctx.stroke();
    for (let x = 18; x < CANVAS_W; x += 48) {
      ctx.fillStyle = flagColors[Math.floor(x / 48) % flagColors.length];
      ctx.beginPath();
      ctx.moveTo(x - 12, 14);
      ctx.lineTo(x + 12, 14);
      ctx.lineTo(x, 34);
      ctx.closePath();
      ctx.fill();
    }

    // Top shoreline rim
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(0, waterTop - 6, CANVAS_W, 6);

    // Water gradient
    const waterGrad = ctx.createLinearGradient(0, waterTop, 0, waterBottom);
    waterGrad.addColorStop(0, '#0284c7');
    waterGrad.addColorStop(0.5, '#0ea5e9');
    waterGrad.addColorStop(1, '#0369a1');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, waterTop, CANVAS_W, waterH);

    // Animated water waves / current lines
    const waveSpeed = isRacing ? 140 : 45;
    const waveShift = (timeSec * waveSpeed) % 90;
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.22)';
    ctx.lineWidth = 2.5;
    for (let row = 0; row < 10; row++) {
      const y = waterTop + 22 + row * (waterH / 10);
      for (let x = -90; x < CANVAS_W + 90; x += 90) {
        const wx = x - waveShift + (row % 2) * 45;
        ctx.beginPath();
        ctx.moveTo(wx, y);
        ctx.quadraticCurveTo(wx + 20, y - 6, wx + 40, y);
        ctx.stroke();
      }
    }

    // Subtle lane dividers when <= 14 ducks
    if (ducks.length > 1 && ducks.length <= 14) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.setLineDash([10, 10]);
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

    // Bottom shoreline & grass bank
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(0, waterBottom, CANVAS_W, 6);
    const botBankGrad = ctx.createLinearGradient(0, waterBottom + 6, 0, CANVAS_H);
    botBankGrad.addColorStop(0, '#22c55e');
    botBankGrad.addColorStop(1, '#15803d');
    ctx.fillStyle = botBankGrad;
    ctx.fillRect(0, waterBottom + 6, CANVAS_W, BANK_BOTTOM - 6);

    // START buoy line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(START_X, waterTop);
    ctx.lineTo(START_X, waterBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(START_X - 36, waterTop - 32, 72, 22);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START', START_X, waterTop - 21);

    // Checkered FINISH line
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

    // Finish banner
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(FINISH_X - 24, waterTop - 34, 78, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    ctx.fillText('🏁 FINISH', FINISH_X + 15, waterTop - 22);

    if (ducks.length === 0) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(CANVAS_W / 2 - 190, CANVAS_H / 2 - 36, 380, 72);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 24px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No ducks in the river yet!', CANVAS_W / 2, CANVAS_H / 2);
      return;
    }

    // Determine duck size based on count
    const count = ducks.length;
    const scale =
      count <= 6 ? 1.15 : count <= 12 ? 0.92 : count <= 24 ? 0.72 : count <= 50 ? 0.56 : 0.44;
    const padY = Math.max(26, 34 * scale);

    // Sort top-to-bottom so overlapping ducks look natural
    const sortedDucks = [...ducks].sort((a, b) => a.yRatio - b.yRatio);

    // Find current leader index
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

    sortedDucks.forEach((duck) => {
      const x = START_X + duck.progress * (FINISH_X - START_X);
      const baseY = waterTop + padY + duck.yRatio * (waterH - padY * 2);
      const bob = Math.sin(timeSec * (isRacing ? 9 : 3.5) + duck.bobOffset) * (isRacing ? 4.5 : 2.5);
      const y = baseY + bob;
      const tilt = Math.cos(timeSec * (isRacing ? 8 : 3) + duck.bobOffset) * 0.08;

      // Water wake ripples behind duck
      if (isRacing) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = Math.max(1.5, 2.5 * scale);
        ctx.beginPath();
        ctx.moveTo(x - 16 * scale, y + 8 * scale);
        ctx.lineTo(x - 42 * scale, y + 2 * scale);
        ctx.moveTo(x - 16 * scale, y + 12 * scale);
        ctx.lineTo(x - 40 * scale, y + 19 * scale);
        ctx.stroke();
        ctx.restore();
      }

      // Draw cute rubber ducky
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);
      ctx.scale(scale, scale);

      // Water shadow
      ctx.fillStyle = 'rgba(3, 105, 161, 0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 14, 22, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tail
      ctx.fillStyle = duck.palette.body;
      ctx.beginPath();
      ctx.moveTo(-14, 2);
      ctx.lineTo(-24, -6);
      ctx.lineTo(-18, 9);
      ctx.closePath();
      ctx.fill();

      // Body
      ctx.fillStyle = duck.palette.body;
      ctx.beginPath();
      ctx.ellipse(-2, 5, 19, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ca8a04';
      ctx.stroke();

      // Wing
      ctx.fillStyle = duck.palette.wing;
      ctx.beginPath();
      ctx.ellipse(-5, 6, 10, 6, -0.15, 0, Math.PI * 2);
      ctx.fill();

      // Head
      ctx.fillStyle = duck.palette.body;
      ctx.beginPath();
      ctx.arc(12, -8, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Colored racing cap / headband
      ctx.fillStyle = duck.palette.hat;
      ctx.beginPath();
      ctx.arc(12, -11, 10.5, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();

      // Beak
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(21, -9);
      ctx.lineTo(31, -6);
      ctx.lineTo(21, -3);
      ctx.closePath();
      ctx.fill();

      // Eye
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(16, -10, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(16.8, -10.8, 0.9, 0, Math.PI * 2);
      ctx.fill();

      // Crown if currently in 1st place during race
      if (isRacing && duck.index === leaderIndex) {
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(5, -21);
        ctx.lineTo(7, -29);
        ctx.lineTo(12, -24);
        ctx.lineTo(17, -29);
        ctx.lineTo(19, -21);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();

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
        const pillY = y - 26 * scale - pillH;

        ctx.fillStyle =
          isRacing && duck.index === leaderIndex
            ? 'rgba(245, 158, 11, 0.95)'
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
  };

  // Idle gentle bobbing loop when not racing
  useEffect(() => {
    if (racing) return;
    ducksRef.current = buildIdleDucks(entries);
    setLeaders([]);
    setRacePct(0);
    setTimeLeftSec(safeDurationSec);

    let running = true;
    const renderIdle = (now: number) => {
      if (!running) return;
      drawScene(ducksRef.current, now / 1000, false);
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

    // Pick a close runner-up so the finish is thrilling
    const otherIndices = ducks.map((d) => d.index).filter((idx) => idx !== safeWinnerIdx);
    const runnerUpIdx =
      otherIndices.length > 0
        ? otherIndices[Math.floor(Math.random() * otherIndices.length)]
        : -1;

    ducks.forEach((d) => {
      if (d.index === safeWinnerIdx) {
        d.finalTarget = 1.0;
      } else if (d.index === runnerUpIdx) {
        d.finalTarget = 0.94 + Math.random() * 0.035; // Photo finish!
      } else {
        d.finalTarget = 0.72 + Math.random() * 0.21;
      }
    });

    ducksRef.current = ducks;
    playStartHorn(soundEnabledRef.current);

    const raceDurationMs = safeDurationSec * 1000;
    const startTime = performance.now();
    let lastHudUpdate = 0;
    let lastQuackTime = startTime + 900;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / raceDurationMs);

      ducks.forEach((d) => {
        // Base smooth progression
        const easedBase = t < 0.5 ? 2 * t * t * 0.5 + t * 0.5 : t;
        // Dramatic mid-race wave surges that fade out cleanly near t = 0 and t = 1
        const envelope = Math.sin(t * Math.PI);
        const surge =
          envelope *
          (Math.sin(t * Math.PI * d.freq1 + d.phase1) * d.amp1 +
            Math.sin(t * Math.PI * d.freq2 + d.phase2) * d.amp2);

        let prog: number;
        if (d.index === safeWinnerIdx) {
          // Stay competitively in the pack, then hit a thrilling final-stretch wave!
          const lateBoost = Math.pow(t, 3.2) * 0.14;
          const packPace = easedBase * 0.86 + lateBoost + surge * (1 - t * 0.65);
          // Guarantee exact arrival at 1.0 when t = 1
          prog = t >= 0.98 ? 1.0 : Math.min(0.995, Math.max(0, packPace));
          if (t === 1) prog = 1.0;
        } else {
          prog = easedBase * d.finalTarget + surge;
          // Never let a non-winner cross 1.0 before the winner
          const cap = Math.min(d.finalTarget, 0.975);
          prog = Math.min(cap, Math.max(0, prog));
        }

        d.progress = prog;
      });

      drawScene(ducks, now / 1000, true);

      // Periodic duck quack SFX during exciting surges
      if (now - lastQuackTime > 1250 + Math.random() * 900 && t < 0.92) {
        playQuack(soundEnabledRef.current);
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
          <span className="hud-label">{racing ? 'LIVE LEADERS:' : 'READY AT THE STARTING LINE'}</span>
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

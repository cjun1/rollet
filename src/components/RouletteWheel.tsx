import { useEffect, useRef } from 'react';
import { Entry } from '../types';
import { playTick } from '../lib/sound';

const SLICE_COLORS = [
  '#f43f5e',
  '#f97316',
  '#eab308',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f59e0b',
  '#6366f1',
  '#22c55e'
];

const TWO_PI = Math.PI * 2;
const POINTER_ANGLE = 1.5 * Math.PI; // Top 12 o'clock

interface RouletteWheelProps {
  entries: Entry[];
  spinning: boolean;
  spinTrigger: number;
  targetIndex: number | null;
  soundEnabled: boolean;
  onSpinEnd: (winnerIndex: number) => void;
}

export function RouletteWheel({
  entries,
  spinning,
  spinTrigger,
  targetIndex,
  soundEnabled,
  onSpinEnd
}: RouletteWheelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<number>(0);
  const animRef = useRef<number | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const onSpinEndRef = useRef(onSpinEnd);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    onSpinEndRef.current = onSpinEnd;
  }, [onSpinEnd]);

  const drawWheel = (rotation: number, items: Entry[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const center = size / 2;
    const radius = center - 18;

    ctx.clearRect(0, 0, size, size);

    // Outer decorative rim
    ctx.save();
    ctx.beginPath();
    ctx.arc(center, center, radius + 12, 0, TWO_PI);
    const rimGrad = ctx.createLinearGradient(0, 0, size, size);
    rimGrad.addColorStop(0, '#fbbf24');
    rimGrad.addColorStop(0.5, '#f59e0b');
    rimGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = rimGrad;
    ctx.fill();
    ctx.restore();

    if (items.length === 0) {
      ctx.beginPath();
      ctx.arc(center, center, radius, 0, TWO_PI);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 26px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No entries yet', center, center);
      return;
    }

    const sliceAngle = TWO_PI / items.length;

    items.forEach((entry, i) => {
      const startAngle = rotation + i * sliceAngle;
      const endAngle = startAngle + sliceAngle;

      ctx.beginPath();
      ctx.moveTo(center, center);
      ctx.arc(center, center, radius, startAngle, endAngle);
      ctx.closePath();

      ctx.fillStyle = SLICE_COLORS[i % SLICE_COLORS.length];
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.stroke();

      // Label
      ctx.save();
      ctx.translate(center, center);
      ctx.rotate(startAngle + sliceAngle / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 4;

      const fontSize = items.length > 24 ? 14 : items.length > 14 ? 18 : items.length > 8 ? 22 : 26;
      ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;

      const maxChars = items.length > 20 ? 12 : 16;
      const label = entry.name.length > maxChars ? `${entry.name.slice(0, maxChars - 1)}…` : entry.name;
      ctx.fillText(label, radius - 26, 0);
      ctx.restore();
    });

    // Rim pegs
    items.forEach((_, i) => {
      const pegAngle = rotation + i * sliceAngle;
      const px = center + Math.cos(pegAngle) * (radius + 2);
      const py = center + Math.sin(pegAngle) * (radius + 2);
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, TWO_PI);
      ctx.fillStyle = '#fffbeb';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#92400e';
      ctx.stroke();
    });

    // Center hub
    ctx.beginPath();
    ctx.arc(center, center, 44, 0, TWO_PI);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(center, center, 16, 0, TWO_PI);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
  };

  // Redraw when entries change (while idle)
  useEffect(() => {
    if (!spinning) {
      drawWheel(rotationRef.current, entries);
    }
  }, [entries, spinning]);

  // Run spin animation when spinTrigger increments
  useEffect(() => {
    if (spinTrigger === 0 || targetIndex === null || entries.length === 0) return;

    const safeIndex = Math.max(0, Math.min(entries.length - 1, targetIndex));
    const sliceAngle = TWO_PI / entries.length;
    // Land naturally inside [22%, 78%] of the target slice
    const sliceOffset = 0.22 + Math.random() * 0.56;
    const desiredMod =
      (((POINTER_ANGLE - (safeIndex + sliceOffset) * sliceAngle) % TWO_PI) + TWO_PI) % TWO_PI;

    const startRotation = rotationRef.current;
    const currentMod = ((startRotation % TWO_PI) + TWO_PI) % TWO_PI;
    const delta = (((desiredMod - currentMod) % TWO_PI) + TWO_PI) % TWO_PI;
    const extraSpins = (6 + Math.floor(Math.random() * 3)) * TWO_PI;
    const finalRotation = startRotation + extraSpins + delta;

    const durationMs = 5400;
    const startTime = performance.now();
    let lastSliceUnderPointer = -1;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Smooth quartic ease-out
      const eased = 1 - Math.pow(1 - t, 4);
      const current = startRotation + (finalRotation - startRotation) * eased;

      rotationRef.current = current;
      drawWheel(current, entries);

      const wheelAngleAtPointer = (((POINTER_ANGLE - current) % TWO_PI) + TWO_PI) % TWO_PI;
      const currentSlice = Math.floor(wheelAngleAtPointer / sliceAngle) % entries.length;
      if (currentSlice !== lastSliceUnderPointer) {
        if (lastSliceUnderPointer !== -1) {
          playTick(soundEnabledRef.current);
        }
        lastSliceUnderPointer = currentSlice;
      }

      if (t < 1) {
        animRef.current = requestAnimationFrame(step);
      } else {
        rotationRef.current = finalRotation % TWO_PI;
        drawWheel(rotationRef.current, entries);
        animRef.current = null;
        onSpinEndRef.current(safeIndex);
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
    // Intentionally trigger only on spinTrigger change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinTrigger]);

  return (
    <div className="wheel-wrapper">
      <div className="wheel-pointer" aria-hidden="true">
        <svg viewBox="0 0 40 48" width="44" height="52">
          <path
            d="M20 46 L4 10 C2 5 6 2 11 2 L29 2 C34 2 38 5 36 10 Z"
            fill="#ef4444"
            stroke="#fffbeb"
            strokeWidth="3"
          />
          <circle cx="20" cy="13" r="5" fill="#fffbeb" />
        </svg>
      </div>
      <canvas
        ref={canvasRef}
        width={680}
        height={680}
        className={`wheel-canvas ${spinning ? 'is-spinning' : ''}`}
      />
    </div>
  );
}

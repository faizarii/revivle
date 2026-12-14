import { useEffect, useRef } from "react";

export default function VintageTvEffect() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(320, Math.floor(window.innerWidth * dpr));
      height = Math.max(240, Math.floor(window.innerHeight * dpr));
      canvas.width = width;
      canvas.height = height;
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });

    let rafId = 0;
    let lastFrame = 0;
    let rollY = -height * 0.25;
    let scratchX = width * 0.22;
    let scratchFrames = 0;
    const frameInterval = 1000 / 20; // Vintage 20fps analog cadence

    const render = (now: number) => {
      ctx.clearRect(0, 0, width, height);

      // 1. Gentle warm CRT phosphor breathing (very subtle, never harsh strobing)
      const breath = 0.028 + Math.sin(now * 0.0045) * 0.008 + Math.sin(now * 0.013) * 0.004;
      const glow = ctx.createRadialGradient(
        width * 0.5,
        height * 0.48,
        width * 0.05,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.65
      );
      glow.addColorStop(0, `rgba(240, 214, 168, ${breath.toFixed(4)})`);
      glow.addColorStop(0.55, `rgba(180, 175, 164, ${(breath * 0.35).toFixed(4)})`);
      glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // 2. Classic slow-drifting CRT vertical refresh hum bar
      rollY += height * 0.0065;
      if (rollY > height * 1.2) rollY = -height * 0.28;
      const barH = height * 0.22;
      const barGrad = ctx.createLinearGradient(0, rollY - barH, 0, rollY + barH);
      barGrad.addColorStop(0, "rgba(242, 232, 210, 0)");
      barGrad.addColorStop(0.5, "rgba(242, 232, 210, 0.042)");
      barGrad.addColorStop(1, "rgba(242, 232, 210, 0)");
      ctx.fillStyle = barGrad;
      ctx.fillRect(0, rollY - barH, width, barH * 2);

      // 3. Occasional delicate vintage vertical film hair/scratch (stays away from center text)
      if (scratchFrames <= 0 && Math.random() < 0.08) {
        const leftSide = Math.random() < 0.5;
        scratchX = leftSide
          ? width * (0.07 + Math.random() * 0.22)
          : width * (0.71 + Math.random() * 0.22);
        scratchFrames = 2 + ((Math.random() * 5) | 0);
      }
      if (scratchFrames > 0) {
        scratchFrames -= 1;
        const driftX = scratchX + (Math.random() - 0.5) * 1.5;
        ctx.strokeStyle = `rgba(242, 232, 212, ${(0.05 + Math.random() * 0.06).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(driftX, 0);
        ctx.lineTo(driftX + (Math.random() - 0.5) * 2, height);
        ctx.stroke();
      }

      // 4. Sparse delicate vintage dust motes (a handful of subtle specks, zero snow)
      const speckCount = 18;
      for (let i = 0; i < speckCount; i++) {
        const sx = Math.random() * width;
        const sy = Math.random() * height;
        const r = 0.6 + Math.random() * 1.25;
        const alpha = 0.04 + Math.random() * 0.09;
        ctx.fillStyle = `rgba(242, 234, 216, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      lastFrame = now;
    };

    if (!reducedMotion) {
      render(performance.now());
      const loop = (now: number) => {
        if (now - lastFrame >= frameInterval) {
          render(now);
        }
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="vintage-tv-layer" aria-hidden="true">
      <canvas ref={canvasRef} className="vintage-tv-canvas" />
      <div className="vintage-tv-scanlines" />
      <div className="vintage-tv-glass" />
      <div className="vintage-tv-bezel" />
    </div>
  );
}

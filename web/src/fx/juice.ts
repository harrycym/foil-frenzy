// Visual juice: one full-screen particle canvas (confetti, sparks, coins), screen shake, flashes, haptics.

interface P { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: "spark" | "confetti" | "coin" | "star"; rot: number; vr: number; tx?: number; ty?: number }

const parts: P[] = [];
let cv: HTMLCanvasElement, g: CanvasRenderingContext2D, raf = 0, dpr = 1;

export function initJuice() {
  cv = document.createElement("canvas");
  cv.id = "fx";
  document.body.appendChild(cv);
  g = cv.getContext("2d")!;
  const size = () => { dpr = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  size();
  addEventListener("resize", size);
}

function loop() {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life++;
    if (p.kind === "coin" && p.tx !== undefined) {
      const t = p.life / p.max;
      p.x += (p.tx - p.x) * (0.04 + t * 0.2);
      p.y += (p.ty! - p.y) * (0.04 + t * 0.2) + p.vy;
      p.vy *= 0.9;
    } else {
      p.x += p.vx; p.y += p.vy;
      p.vy += p.kind === "confetti" ? 0.12 : 0.05;
      p.vx *= 0.985;
    }
    p.rot += p.vr;
    const a = Math.max(0, 1 - p.life / p.max);
    g.globalAlpha = p.kind === "confetti" ? Math.min(1, a * 2) : a;
    g.fillStyle = p.color;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    if (p.kind === "confetti") g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    else if (p.kind === "coin") {
      g.beginPath(); g.ellipse(0, 0, p.size, p.size * Math.abs(Math.cos(p.rot)) + 1, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#B8860B"; g.lineWidth = 1.5; g.stroke();
    } else if (p.kind === "star") {
      g.beginPath();
      for (let k = 0; k < 8; k++) { const r = k % 2 ? p.size * 0.35 : p.size; g.lineTo(Math.cos((k * Math.PI) / 4) * r, Math.sin((k * Math.PI) / 4) * r); }
      g.fill();
    } else { g.beginPath(); g.arc(0, 0, p.size, 0, Math.PI * 2); g.fill(); }
    g.restore();
    if (p.life >= p.max) parts.splice(i, 1);
  }
  g.globalAlpha = 1;
  raf = parts.length ? requestAnimationFrame(loop) : 0;
}
function kick() { if (!raf) raf = requestAnimationFrame(loop); }

const HOLO = ["#FF3D8B", "#FF7A1A", "#FFC53D", "#7CFF6B", "#3FD8FF", "#A86BFF"];

export function burst(x: number, y: number, opts: { n?: number; colors?: string[]; kind?: P["kind"]; speed?: number; size?: number; life?: number } = {}) {
  const { n = 24, colors = HOLO, kind = "spark", speed = 6, size = 3, life = 50 } = opts;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.4 + Math.random() * 0.8);
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (kind === "confetti" ? 3 : 0), life: 0, max: life * (0.7 + Math.random() * 0.6), size: size * (0.6 + Math.random() * 0.8), color: colors[i % colors.length], kind, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4 });
  }
  kick();
}

export function confettiRain(n = 120, colors = HOLO) {
  for (let i = 0; i < n; i++) {
    parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.5, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, life: 0, max: 160 + Math.random() * 60, size: 8 + Math.random() * 6, color: colors[i % colors.length], kind: "confetti", rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 });
  }
  kick();
}

/** Coins fly from (x,y) to a target element (the balance). */
export function coinsTo(x: number, y: number, target: Element | null, n = 14) {
  const r = target?.getBoundingClientRect();
  const tx = r ? r.left + r.width / 2 : innerWidth / 2, ty = r ? r.top + r.height / 2 : 20;
  for (let i = 0; i < n; i++) {
    parts.push({ x: x + (Math.random() - 0.5) * 60, y: y + (Math.random() - 0.5) * 40, vx: 0, vy: -4 - Math.random() * 4, life: -i * 2, max: 55, size: 7, color: "#FFC53D", kind: "coin", rot: Math.random() * 6, vr: 0.25, tx, ty });
  }
  kick();
}

export function shake(el: Element = document.body, strength: "s" | "m" | "l" = "m") {
  el.classList.remove("shake-s", "shake-m", "shake-l");
  void (el as HTMLElement).offsetWidth;
  el.classList.add(`shake-${strength}`);
  setTimeout(() => el.classList.remove(`shake-${strength}`), 700);
}

export function flash(color = "#fff", ms = 380) {
  const f = document.createElement("div");
  f.className = "flash";
  f.style.background = color;
  f.style.animationDuration = `${ms}ms`;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), ms + 30);
}

const VIBES: Record<number, number[]> = { 0: [8], 1: [20, 30, 20], 2: [40, 40, 60], 3: [80, 50, 80, 50, 160], 4: [120, 60, 120, 60, 120, 60, 400] };
export function buzz(pattern: number | number[]) {
  try { navigator.vibrate?.(typeof pattern === "number" ? VIBES[pattern] ?? [10] : pattern); } catch { /* not supported */ }
}

/** Animated number roll-up inside an element. */
export function rollNumber(el: HTMLElement, from: number, to: number, fmt: (n: number) => string, ms = 700) {
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = 1 - (1 - k) ** 3;
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function floatText(x: number, y: number, text: string, color = "#FFC53D") {
  const d = document.createElement("div");
  d.className = "float-text";
  d.textContent = text;
  d.style.left = `${x}px`;
  d.style.top = `${y}px`;
  d.style.color = color;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 1300);
}

import L from 'leaflet';

// Wind streak animation for the admin Disease Map: the web port of the mobile
// app's WIND_OVERLAY_SCRIPT (oryzawatch_mobile/src/utils/windOverlay.ts).
//
// The canvas lives in its own Leaflet pane (z-index 450): above the tiles,
// hotspot circles and heat plume (overlay pane, 400) but below markers (600)
// and popups (700), so pins stay readable and clickable. pointer-events: none
// keeps drag, zoom and clicks going to the map. Wind is treated as uniform
// across the view, so streaks live in screen coordinates and the canvas is
// re-pinned to the screen's top-left whenever the map moves.

export interface WindOverlay {
  /** Start (or re-aim) the streaks; dx/dy come from windFlowVector(). */
  start: (dx: number, dy: number) => void;
  stop: () => void;
  /** Stop and detach from the map. Call before map.remove(). */
  destroy: () => void;
}

// The admin map uses light street tiles, where the mobile app's white streaks
// would vanish, so streaks are drawn in the wind button's sky blue.
const STREAK_RGB = '3,105,161';
const COUNT = 130;

interface Particle {
  x: number;
  y: number;
  age: number;
  life: number;
  k: number;
  phase: number;
}

export function createWindOverlay(map: L.Map): WindOverlay {
  const pane = map.getPane('owWind') ?? map.createPane('owWind');
  pane.style.zIndex = '450';
  pane.style.pointerEvents = 'none';
  const canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.pointerEvents = 'none';
  // The app's global CSS gives canvases max-width: 100%, and Leaflet panes are
  // 0px wide, which would squash the canvas to nothing.
  canvas.style.maxWidth = 'none';
  canvas.style.maxHeight = 'none';
  pane.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let particles: Particle[] = [];
  let vx = 0;
  let vy = 0;
  let raf: number | null = null;
  let w = 0;
  let h = 0;
  let frame = 0;

  const size = () => {
    if (!ctx) return;
    const s = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    w = s.x;
    h = s.y;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const pin = () => {
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
  };
  const spawn = (p: Partial<Particle>): Particle => {
    p.x = Math.random() * w;
    p.y = Math.random() * h;
    p.age = 0;
    p.life = 60 + Math.random() * 80;
    p.k = 0.7 + Math.random() * 0.6; // per-streak speed variation
    p.phase = Math.random() * Math.PI * 2; // per-streak wobble offset
    return p as Particle;
  };

  const tick = () => {
    if (!ctx) return;
    frame++;
    // Fade what was drawn before, leaving short trails behind each streak.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.07)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.2;
    for (const p of particles) {
      // A slight sideways wobble so the streaks look like moving air rather
      // than rain falling in straight lines.
      const wob = Math.sin(frame * 0.05 + p.phase) * 0.35;
      const nx = p.x + (vx - vy * wob) * p.k;
      const ny = p.y + (vy + vx * wob) * p.k;
      const fade = Math.min(1, p.age / 12, (p.life - p.age) / 12);
      ctx.strokeStyle = `rgba(${STREAK_RGB},${0.8 * Math.max(fade, 0)})`;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      p.x = nx;
      p.y = ny;
      p.age++;
      if (p.age > p.life || p.x < -10 || p.x > w + 10 || p.y < -10 || p.y > h + 10) spawn(p);
    }
    raf = requestAnimationFrame(tick);
  };

  // Leaflet scales the panes during a zoom animation; hide the streaks for
  // that moment instead of letting them stretch.
  const onZoomStart = () => {
    canvas.style.visibility = 'hidden';
  };
  const onZoomEnd = () => {
    pin();
    canvas.style.visibility = 'visible';
  };
  map.on('resize', size);
  map.on('move', pin);
  map.on('zoomstart', onZoomStart);
  map.on('zoomend', onZoomEnd);

  const stop = () => {
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    ctx?.clearRect(0, 0, w, h);
  };

  return {
    start(dx, dy) {
      vx = dx;
      vy = dy;
      if (raf !== null) return;
      size();
      pin();
      particles = [];
      for (let i = 0; i < COUNT; i++) {
        const p = spawn({});
        p.age = Math.random() * p.life; // stagger so they don't all pop in at once
        particles.push(p);
      }
      raf = requestAnimationFrame(tick);
    },
    stop,
    destroy() {
      stop();
      map.off('resize', size);
      map.off('move', pin);
      map.off('zoomstart', onZoomStart);
      map.off('zoomend', onZoomEnd);
      canvas.remove();
    },
  };
}

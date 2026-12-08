// Wind streak animation for the Leaflet map inside MapScreen's WebView.
//
// WIND_OVERLAY_SCRIPT runs inside the map page (after `map` exists) and
// defines window.owWind.start(dx, dy) / stop(). dx/dy come from
// windFlowVector(): pixels per frame in screen coordinates.
//
// The canvas lives in its own Leaflet pane (z-index 450): above the imagery,
// hotspot circles and heat layer (overlay pane, 400) but below markers (600)
// and popups (700), so pins stay readable and tappable. pointer-events: none
// keeps drag, pinch and taps going to the map. Wind is treated as uniform
// across the view, so streaks live in screen coordinates and the canvas is
// re-pinned to the screen's top-left whenever the map moves.

export const WIND_OVERLAY_SCRIPT = `
(function () {
  var pane = map.createPane('owWind');
  pane.style.zIndex = 450;
  pane.style.pointerEvents = 'none';
  var canvas = document.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.pointerEvents = 'none';
  pane.appendChild(canvas);
  var ctx = canvas.getContext('2d');
  var COUNT = 130;
  var particles = [];
  var vx = 0, vy = 0, raf = null, w = 0, h = 0, frame = 0;

  function size() {
    var s = map.getSize();
    var dpr = window.devicePixelRatio || 1;
    w = s.x; h = s.y;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function pin() {
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
  }
  function spawn(p) {
    p.x = Math.random() * w; p.y = Math.random() * h;
    p.age = 0; p.life = 60 + Math.random() * 80;
    p.k = 0.7 + Math.random() * 0.6;      // per-streak speed variation
    p.phase = Math.random() * Math.PI * 2; // per-streak wobble offset
    return p;
  }
  function tick() {
    frame++;
    // Fade what was drawn before, leaving short trails behind each streak.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.07)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.2;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      // A slight sideways wobble so the streaks look like moving air rather
      // than rain falling in straight lines.
      var wob = Math.sin(frame * 0.05 + p.phase) * 0.35;
      var nx = p.x + (vx - vy * wob) * p.k;
      var ny = p.y + (vy + vx * wob) * p.k;
      var fade = Math.min(1, p.age / 12, (p.life - p.age) / 12);
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.85 * Math.max(fade, 0)) + ')';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke();
      p.x = nx; p.y = ny; p.age++;
      if (p.age > p.life || p.x < -10 || p.x > w + 10 || p.y < -10 || p.y > h + 10) spawn(p);
    }
    raf = requestAnimationFrame(tick);
  }

  map.on('resize', size);
  map.on('move', pin);
  // Leaflet scales the panes during a zoom animation; hide the streaks for
  // that moment instead of letting them stretch.
  map.on('zoomstart', function () { canvas.style.visibility = 'hidden'; });
  map.on('zoomend', function () { pin(); canvas.style.visibility = 'visible'; });

  window.owWind = {
    start: function (dx, dy) {
      vx = dx; vy = dy;
      if (raf !== null) return;
      size(); pin();
      particles = [];
      for (var i = 0; i < COUNT; i++) {
        var p = spawn({});
        p.age = Math.random() * p.life; // stagger so they don't all pop in at once
        particles.push(p);
      }
      raf = requestAnimationFrame(tick);
    },
    stop: function () {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      ctx.clearRect(0, 0, w, h);
    }
  };
})();
`;

export function windStartJs(dx: number, dy: number): string {
  return `window.owWind && window.owWind.start(${dx}, ${dy}); true;`;
}

export const WIND_STOP_JS = 'window.owWind && window.owWind.stop(); true;';

// Wind maths for the Disease Map's wind animation. Same formulas as the
// mobile app (oryzawatch_mobile/src/utils/wind.ts) so both show the same wind.

/**
 * Screen-space velocity (pixels per animation frame) for wind streaks.
 *
 * `fromDeg` is the meteorological direction the wind blows FROM, as Open-Meteo
 * reports it (0 = from the north, 90 = from the east). The streaks travel the
 * opposite way. Screen y grows downward, so north is -dy. Speed is capped at
 * 40 km/h so a gale doesn't turn the streaks into a blur, and calm air still
 * drifts slightly so the user can see the animation is running.
 */
export function windFlowVector(fromDeg: number, speedKmh: number): { dx: number; dy: number } {
  const towardRad = (((fromDeg + 180) % 360) * Math.PI) / 180;
  const pxPerFrame = 0.6 + Math.min(Math.max(speedKmh, 0), 40) * 0.12;
  return {
    dx: Math.sin(towardRad) * pxPerFrame,
    dy: -Math.cos(towardRad) * pxPerFrame,
  };
}

/** Badge text such as "NE · 11 km/h", or "Calm" below 1 km/h. */
export function windLabel(cardinal: string, speedKmh: number): string {
  return speedKmh < 1 ? 'Calm' : `${cardinal} · ${Math.round(speedKmh)} km/h`;
}

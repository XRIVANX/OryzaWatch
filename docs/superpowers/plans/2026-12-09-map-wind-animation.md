# Map Wind Animation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A wind button under Heat Map Mode on the phone's Disease Map that toggles animated streaks blowing in the real live wind direction.

**Architecture:** A pure helper turns Open-Meteo wind (direction it blows *from*, km/h) into a screen-space streak velocity. A canvas overlay script injected into the existing Leaflet WebView draws the streaks with `pointer-events: none`; React Native toggles it through `injectJavaScript`, and bakes the current state into the HTML so a map reload keeps it running.

**Tech Stack:** Expo SDK 54, React Native 0.81, react-native-webview 13.15, Leaflet 1.9.4, Node 25 built-in test runner (strips TS types natively).

**Spec:** `docs/superpowers/specs/2026-12-09-map-wind-animation-design.md`

## Global Constraints

- No new npm dependencies; no backend changes.
- Open-Meteo `wind_direction_10m` is the direction the wind comes **from** (0 = N, 90 = E). Streaks move toward `from + 180`.
- Map gestures (drag, pinch, popups) must keep working while streaks run.
- Button sits directly under the Heat Map Mode pill (`top: 14, right: 14`).

## Review Focus

- Calm wind (0 km/h): streaks must still be visible but barely drifting, and the badge must read "Calm", not "N · 0 km/h".
- Weather fetch fails / no municipality: tapping shows the existing ThemedDialog error, button stays off, nothing crashes.
- Map HTML reloads while wind is on (hotspot poll changes, Heat Map toggle): streaks come back on without another tap.
- Heat Map ON + wind ON at once: Live Weather card must not overlap the wind button.
- Leaving the Map tab: the canvas `requestAnimationFrame` loop stops with the WebView; no RN timer left running.

---

### Task 1: Wind maths helper

**Files:**
- Create: `oryzawatch_mobile/src/utils/wind.ts` (no imports, so Node can load it directly)
- Test: `oryzawatch_mobile/tests/wind.test.ts` (outside `src/`, run with `node --test`)

**Interfaces:**
- Produces: `windFlowVector(fromDeg: number, speedKmh: number): { dx: number; dy: number }` — unit-direction × pixels-per-frame, screen coords (dy positive = down/south). Speed mapping: `pxPerFrame = 0.6 + Math.min(speedKmh, 40) * 0.12`.
- Produces: `windLabel(cardinal: string, speedKmh: number): string` — `"Calm"` when `speedKmh < 1`, else `` `${cardinal} · ${Math.round(speedKmh)} km/h` ``.

- [ ] **Step 1: Write failing tests**
  - `windFlowVector(0, 10)` (from N) → `dx ≈ 0`, `dy > 0` (moves down/south).
  - `windFlowVector(90, 10)` (from E) → `dx < 0`, `dy ≈ 0` (moves west).
  - `windFlowVector(225, 10)` (from SW) → `dx > 0`, `dy < 0` (moves NE).
  - magnitude of `windFlowVector(0, 40)` > magnitude of `windFlowVector(0, 5)`; magnitude at 0 km/h equals `0.6`; 100 km/h equals 40 km/h (capped).
  - `windLabel('NE', 11.4)` → `'NE · 11 km/h'`; `windLabel('N', 0.4)` → `'Calm'`.
- [ ] **Step 2:** `node --test tests/wind.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement both functions in `src/utils/wind.ts`.
- [ ] **Step 4:** `node --test tests/wind.test.ts` → all pass.

### Task 2: Expose wind degrees from the weather API

**Files:**
- Modify: `oryzawatch_mobile/src/api/weather.ts` (`CurrentWeather`, `getCurrentWeather`)

**Interfaces:**
- Produces: `CurrentWeather.windDirectionDeg: number` = raw `current.wind_direction_10m`.

- [ ] **Step 1:** Add the field and populate it.
- [ ] **Step 2:** `npx tsc --noEmit` → no errors (existing callers unaffected).

### Task 3: Canvas streak overlay script

**Files:**
- Create: `oryzawatch_mobile/src/utils/windOverlay.ts`

**Interfaces:**
- Consumes: `windFlowVector` (Task 1).
- Produces: `WIND_OVERLAY_SCRIPT: string` — JS that defines `window.owWind = { start(dx, dy), stop() }`: a full-size `<canvas>` over `#map` (`position:absolute; inset:0; z-index:450; pointer-events:none`), ~90 particles, each drawn as a short fading white line (`rgba(255,255,255,0.75)`, width 1.6) trailing its motion, respawning at a random point when it leaves the screen or after a random 60–140-frame life; resizes with the window; `stop()` cancels the `requestAnimationFrame` loop and clears the canvas.
- Produces: `windStartJs(dx: number, dy: number): string` → `` `window.owWind && window.owWind.start(${dx}, ${dy}); true;` `` and `WIND_STOP_JS = 'window.owWind && window.owWind.stop(); true;'`.

- [ ] **Step 1:** Implement; `npx tsc --noEmit` → no errors.

### Task 4: Button, state and wiring in MapScreen

**Files:**
- Modify: `oryzawatch_mobile/src/screens/farmer/MapScreen.tsx`

**Interfaces:**
- Consumes: Tasks 1–3.

- [ ] **Step 1:** State `windMode: boolean`, `windWeather: CurrentWeather | null`, `windLoading: boolean`.
- [ ] **Step 2:** `toggleWind()`: if on → inject `WIND_STOP_JS`, set off. If off → fetch `getCurrentWeather(user.municipality)` (reuse `heatMapWeather` if already loaded); on failure show `setErrorDialog`-style dialog titled "Wind Unavailable"; on success set state on and inject `windStartJs(...)`.
- [ ] **Step 3:** In `generateLeafletHTML`, append `WIND_OVERLAY_SCRIPT`, and when `windMode && windWeather` also the start call, so reloads keep streaks.
- [ ] **Step 4:** Round 44×44 button `styles.windBtn` at `top: 60, right: 14`, Ionicons `leaf-outline`-free choice: use an icon that exists in Ionicons 7 for wind — verify name in `node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json` (prefer a wind/air icon; fall back to `swap-horizontal`). Off: white with sky-blue `#0ea5e9` border/icon; on: filled `#0ea5e9` with white icon; spinner while loading.
- [ ] **Step 5:** When on, a small badge left of the button with `windLabel(...)` and a tiny arrow rotated to `windDirectionDeg + 180`.
- [ ] **Step 6:** Move `styles.weatherCard.top` from `62` to `112`.
- [ ] **Step 7:** `npx tsc --noEmit` clean; `node --test tests/wind.test.ts` still passes.
- [ ] **Step 8:** Check on the phone via Metro: tap on/off, pan/zoom during animation, Heat Map + wind together, leave and return to tab.

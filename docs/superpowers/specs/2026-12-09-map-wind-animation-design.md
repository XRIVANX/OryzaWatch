# Map wind animation — short design

**Intent.** On the phone's Disease Map, let a user see which way the wind is
blowing right now, since wind carries blast spores. Approved by the user in
chat on 2026-12-09 ("Yes, real wind").

**What gets built.**
- A round wind button (`Ionicons` wind-style icon) directly under the
  Heat Map Mode pill, top-right of the map. Tap = wind on (button turns
  filled), tap again = off. Works with or without Heat Map Mode.
- When on: animated streaks drift across the whole map in the real wind
  direction for the user's municipality (from `getCurrentWeather`),
  speed scaled by wind speed, plus a small "NE · 11 km/h" badge.
- The Live Weather card (Heat Map Mode) moves down so it no longer sits
  where the button goes.

**Approaches.**
1. *Canvas overlay inside the Leaflet WebView* (picked): smooth, does not
   block map drag/zoom, toggled by `injectJavaScript` so the map does not
   reload; initial state baked into the HTML so a reload keeps it on.
2. *React Native `Animated` views over the WebView*: many native views,
   heavier, and harder to keep out of the way of map gestures.
3. *Decorative animation not tied to weather*: rejected by the user.

**Non-goals.** Per-location wind fields, forecasts, sound. No backend change.

**Left to the builder.** Streak count/length/colour, badge styling, what to
show if weather cannot load (button shows an error dialog, streaks stay off).

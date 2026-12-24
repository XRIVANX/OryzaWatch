# SMS Alerts — Short Design

Date: 2026-12-25

## Intent

Send OryzaWatch's urgent alerts as text messages, so farmers and MAO admins
are warned even when the app is closed. For the capstone/defense demo, texts go
to a handful of demo phones — not a real farmer rollout.

## Goals

- The urgent alerts that already exist go out by SMS as well as in-app.
- It works for the demo at no cost beyond regular load on one Android phone.
- Built step by step, with each step explained to the user.

## Non-goals

- Push notifications (separate feature).
- A per-user "SMS on/off" setting (the Profile "Notifications" item stays a placeholder for now).
- Delivery reports, replies, or SMS-based commands.

## Anti-goals

- A failed or slow text must never lose or delay the in-app alert.
- Gateway credentials must never be in the code or the repo (pentest/CTF exam context).
- No repeat texts: the existing 6-hour duplicate rule must hold for SMS too.

## Approaches considered

1. **Twilio free trial** — standard and well documented, but only texts
   hand-verified numbers, prefixes every message with a trial notice, and sends
   from a US number that Globe/Smart may delay or filter.
2. **Own Android phone as SMS gateway** — a gateway app sends texts from the
   phone's own local SIM: reliable delivery on PH networks, no prefix, any
   number, costs only load. Needs the phone on and online during the demo.
3. **Paid PH provider (e.g. Semaphore)** — best for a real rollout, but costs
   per text and needs sender-name approval; overkill for a demo.

**Picked: 2 (own Android phone)** — the user's choice.

Gateway app: **SMS Gateway for Android** (open source, sms-gate.app; my call).
No sign-up needed, and it offers two modes with the same API:
- *Cloud mode* (default for the demo): the backend calls `api.sms-gate.app`, which
  relays to the phone. Works whatever Wi-Fi the PC and phone are on.
- *Local mode*: the backend calls the phone directly on the LAN
  (`http://<phone-ip>:8080`); messages never leave the network, but the phone's IP
  changes when Wi-Fi changes.
Switching modes is only a `.env` change.

## Design

**Which alerts get a text** (everything else stays in-app only):
- `Critical Outbreak` — farmer report → admins, and admin broadcast → farmers
- `Incoming Outbreak Warning` — farms in the projected spread path
- `Storm Warning` — area and farm weather monitor

Rule: severity `CRITICAL`, or title `Storm Warning`.

**Where it hooks in:** `alerts/services.py`, where every alert is created
(`_bulk_create` and the two direct creates in `notify_incoming_spread`). After the
in-app alerts are saved, the texts for those same recipients are sent. Because
it runs after the existing duplicate checks, the 6-hour rule applies automatically.

**Message:** `OryzaWatch: <title> - <message>`, the alert text unchanged. Since
texts now cost only load, the full message is kept (at most 2 SMS parts; longer
is trimmed with "…") instead of the single-text limit floated earlier.

**Phone numbers:** `09XXXXXXXXX`, `9XXXXXXXXX`, `639XXXXXXXXX` and `+639XXXXXXXXX`
(spaces/dashes ignored) become `+639XXXXXXXXX`. Missing or invalid numbers
are skipped and logged. All recipients of one alert go in a single gateway request.

**Sending:** a small `alerts/sms.py` module with two backends, chosen in `.env`:
- `log` (default) — writes the text to the server log, sends nothing. For
  development and as a fallback during the defense.
- `smsgate` — POSTs to the gateway's `/message` endpoint with basic auth, using
  `requests` (already a dependency) and a short timeout.

Sending happens on a background thread so a scan upload or alerts poll is never
slowed down; any error is caught and logged. Phone numbers in logs are masked
(`+63912****789`).

**Settings (`.env`, documented in `.env.example`):**
`SMS_BACKEND`, `SMS_GATEWAY_URL`, `SMS_GATEWAY_USERNAME`, `SMS_GATEWAY_PASSWORD`.

**Test command:** `python manage.py send_test_sms 09XXXXXXXXX` sends one text,
to check setup before the demo.

**Tests:** number normalization, which alerts trigger a text, skipped numbers,
gateway failure leaves the in-app alert intact, log backend sends nothing.
The gateway HTTP call is mocked.

## Left to the builder

- Exact gateway request shape is confirmed against the app's docs and with the
  first real test text (step 1 of the build).
- Thread vs. synchronous in tests (tests run synchronously).

## User steps (not code)

- Install SMS Gateway for Android on the demo phone and copy its username/password.
- Put them in `oryzawatch_backend/.env`.
- Make sure demo users have phone numbers on their accounts.

# SMS Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send OryzaWatch's urgent alerts (Critical Outbreak, Incoming Outbreak Warning, Storm Warning) as SMS through an Android phone running SMS Gateway for Android, alongside the existing in-app alerts.

**Architecture:** A new `alerts/sms.py` module owns everything SMS: phone-number normalization, message text, the "is this alert worth a text" rule, and two send backends (`log`, `smsgate`). `alerts/services.py` calls one function, `send_alert_sms(...)`, right after it saves in-app alerts, so the existing 6-hour duplicate checks already gate it. Sending runs on a background thread so request paths are never slowed down, and it never raises.

**Tech Stack:** Django 6 / DRF, `python-decouple` for settings, `requests` (already a dependency), Django test runner with `unittest.mock`.

**Spec:** `docs/superpowers/specs/2026-12-25-sms-alerts-design.md`

**Run tests with** (from `oryzawatch_backend/`, MySQL running): `../.venv/Scripts/python.exe manage.py test <label> -v 2`

## Global Constraints

- Texted alerts: severity `CRITICAL`, or title `Storm Warning`. All others stay in-app only.
- Message format: `OryzaWatch: <title> - <message>`, at most 2 SMS parts (306 GSM-7 characters); longer messages are trimmed.
- Phone formats accepted: `09XXXXXXXXX`, `9XXXXXXXXX`, `639XXXXXXXXX`, `+639XXXXXXXXX` (spaces/dashes ignored), all normalized to `+639XXXXXXXXX`. Anything else is skipped and logged.
- `SMS_BACKEND` defaults to `log`: writes the text to the log and sends nothing.
- Gateway credentials come only from `.env`: `SMS_GATEWAY_URL`, `SMS_GATEWAY_USERNAME`, `SMS_GATEWAY_PASSWORD`. Never hard-coded.
- Phone numbers in logs are masked: `+639123456789` → `+63912****789`.
- A failed, slow, or misconfigured text never raises into the caller and never removes or delays an in-app alert.
- Gateway call: `POST {SMS_GATEWAY_URL}/message`, HTTP basic auth, JSON `{"textMessage": {"text": ...}, "phoneNumbers": [...]}`; any 2xx means accepted. Cloud default URL `https://api.sms-gate.app/3rdparty/v1`; local mode `http://<phone-ip>:8080`.

## Review Focus

- **Non-GSM characters in existing alert text** (the `—` em dash in Critical Outbreak messages): a single non-GSM character switches the SMS to UCS-2 (70 chars per part), tripling the cost and splitting the message. `build_sms_text` must replace `—`/`–` with `-` and trim with `...`, not `…`. → test in Task 1. (Note: the spec says "…", but this plan uses `...` to stay GSM-7.)
- **Two demo accounts sharing one phone** (e.g. a farmer and an admin on the same demo phone): the phone should get one text per alert, not two. → test in Task 1 (`send_alert_sms` dedupes numbers).
- **Gateway down, timing out, or rejecting the password**: the in-app alert is still saved and no exception reaches the view. → tests in Tasks 1 and 2.
- **`SMS_BACKEND=smsgate` with empty credentials** (forgot to fill `.env`): log an error and make no HTTP request. → test in Task 1.
- **A repeat Storm Warning inside the 6-hour window**: no second text. → test in Task 2.

---

### Task 1: SMS module (`alerts/sms.py`) and settings

**Files:**
- Create: `oryzawatch_backend/alerts/sms.py`
- Modify: `oryzawatch_backend/config/settings.py` (add SMS settings at the end)
- Modify: `oryzawatch_backend/.env.example` (document the SMS settings)
- Test: `oryzawatch_backend/alerts/tests_sms.py`

**Interfaces:**
- Produces:
  - `normalize_ph_number(raw: str | None) -> str | None`
  - `mask_number(number: str) -> str`
  - `build_sms_text(title: str, message: str) -> str`
  - `is_sms_worthy(title: str, severity: str) -> bool`
  - `send_sms(phone_numbers: list[str], text: str) -> bool`: synchronous; returns True if the backend accepted it; never raises.
  - `send_alert_sms(recipients: Iterable[User], title: str, message: str, severity: str) -> int`: if worthy, normalizes and dedupes the recipients' `phone_number`s and dispatches `send_sms` (on a daemon thread when `settings.SMS_ASYNC`, inline otherwise). Returns how many numbers were queued (0 if not worthy or no valid numbers). Never raises.
  - Settings: `SMS_BACKEND` (default `'log'`), `SMS_GATEWAY_URL` (default `'https://api.sms-gate.app/3rdparty/v1'`), `SMS_GATEWAY_USERNAME` (default `''`), `SMS_GATEWAY_PASSWORD` (default `''`), `SMS_ASYNC` (default `True`, cast bool), `SMS_TIMEOUT_SECONDS` (default `10`, cast int).

- [ ] **Step 1: Write the failing tests** in `alerts/tests_sms.py` (`django.test.SimpleTestCase` for pure functions; `TestCase` with `@override_settings(SMS_ASYNC=False)` for `send_alert_sms`):

```python
# normalize_ph_number
for raw in ['09123456789', '9123456789', '639123456789', '+639123456789',
            '0912 345 6789', '0912-345-6789']:
    assert normalize_ph_number(raw) == '+639123456789'
for raw in [None, '', '12345', '0812345678', '+14155550100', 'abc09123456789']:
    assert normalize_ph_number(raw) is None

# mask_number
assert mask_number('+639123456789') == '+63912****789'

# build_sms_text
assert build_sms_text('Storm Warning', 'Rough weather.') == 'OryzaWatch: Storm Warning - Rough weather.'
t = build_sms_text('Critical Outbreak', 'Rice Blast Detected in Brgy. Ising — quarantine measures recommended.')
assert '—' not in t and '- quarantine' in t
long = build_sms_text('Incoming Outbreak Warning', 'x' * 500)
assert len(long) == 306 and long.endswith('...')

# is_sms_worthy
assert is_sms_worthy('Critical Outbreak', 'CRITICAL')
assert is_sms_worthy('Incoming Outbreak Warning', 'CRITICAL')
assert is_sms_worthy('Storm Warning', 'WARNING')
assert not is_sms_worthy('High Humidity', 'WARNING')
assert not is_sms_worthy('Wind Direction Change', 'INFO')
assert not is_sms_worthy('Spread Forecast — You Are Clear', 'INFO')
```

`send_sms` tests (patch `alerts.sms.requests.post`):
- `test_log_backend_sends_nothing`: `SMS_BACKEND='log'` → `send_sms(['+639123456789'], 'hi')` is True, `requests.post` not called, and the log (`assertLogs('alerts.sms', 'INFO')`) contains `+63912****789` and not `+639123456789`.
- `test_smsgate_posts_to_gateway`: `SMS_BACKEND='smsgate'`, URL `https://gw.test/3rdparty/v1/`, user `u`, password `p`; mock returns status 202 → True; `post` called once with url `https://gw.test/3rdparty/v1/message`, `auth=('u', 'p')`, `json={'textMessage': {'text': 'hi'}, 'phoneNumbers': ['+639123456789']}`, `timeout=10`.
- `test_smsgate_http_error_returns_false`: mock status 401 → False, no exception.
- `test_smsgate_network_error_returns_false`: `post.side_effect = requests.ConnectionError` → False, no exception.
- `test_smsgate_missing_credentials_makes_no_request`: `SMS_BACKEND='smsgate'`, empty username → False, `post` not called, an ERROR is logged.

`send_alert_sms` tests (patch `alerts.sms.send_sms`, `SMS_ASYNC=False`; make users with `User.objects.create_user`):
- `test_texts_valid_numbers_once_each`: three users with phones `'09123456789'`, `'+639123456789'` (same phone), `'09998887777'`, plus one with `None` and one with `'123'` → returns 2; `send_sms` called once with `['+639123456789', '+639998887777']` (order preserved) and `build_sms_text(title, message)`.
- `test_not_worthy_sends_nothing`: `('High Humidity', '...', 'WARNING')` → returns 0, `send_sms` not called.
- `test_no_valid_numbers_sends_nothing`: all phones blank → 0, not called.
- `test_send_failure_never_raises`: `send_sms.side_effect = RuntimeError` → no exception.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `../.venv/Scripts/python.exe manage.py test alerts.tests_sms -v 2`
Expected: errors with `ModuleNotFoundError: No module named 'alerts.sms'`.

- [ ] **Step 3: Add the settings** to the end of `config/settings.py` using `config(...)`, with the names, defaults and casts listed under Interfaces.

- [ ] **Step 4: Implement `alerts/sms.py`** with the signatures above. Notes:
  - `logger = logging.getLogger(__name__)`.
  - `normalize_ph_number`: strip spaces and dashes; then match `^(?:\+?63|0)?(9\d{9})$` and return `'+63' + group(1)`.
  - `build_sms_text`: replace `—` and `–` with `-` in title and message, join as `OryzaWatch: {title} - {message}`, and if longer than 306 cut to 303 + `'...'`.
  - `is_sms_worthy`: `severity == 'CRITICAL' or title == 'Storm Warning'`.
  - `send_sms`: dispatch on `settings.SMS_BACKEND`. `'log'` logs at INFO with masked numbers. `'smsgate'` checks credentials (ERROR log + False if missing), then POSTs as in Global Constraints with `url.rstrip('/') + '/message'`, and returns `200 <= status < 300`. Catch `requests.RequestException`, log at ERROR, return False. An unknown backend logs an ERROR and returns False. Never log the password.
  - `send_alert_sms`: wrap the whole body in try/except Exception (log, return 0). Dispatch with `threading.Thread(target=send_sms, args=(...), daemon=True).start()` when `settings.SMS_ASYNC`, otherwise call it inline.

- [ ] **Step 5: Document in `.env.example`**: an "SMS alerts" block with `SMS_BACKEND=log`, `SMS_GATEWAY_URL=https://api.sms-gate.app/3rdparty/v1`, empty `SMS_GATEWAY_USERNAME=` / `SMS_GATEWAY_PASSWORD=`, and comments explaining `log` vs `smsgate`, cloud vs local URL (`http://<phone-ip>:8080`), and that the values come from the SMS Gateway app on the demo phone.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `../.venv/Scripts/python.exe manage.py test alerts.tests_sms -v 2`
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add -- alerts/sms.py alerts/tests_sms.py config/settings.py .env.example
git commit -m "feat(alerts): add SMS module with log and Android gateway backends" -- alerts/sms.py alerts/tests_sms.py config/settings.py .env.example
```

---

### Task 2: Send texts when urgent alerts are created

**Files:**
- Modify: `oryzawatch_backend/alerts/services.py`
- Test: `oryzawatch_backend/alerts/tests_sms.py` (new `AlertServicesSmsTestCase`)

**Interfaces:**
- Consumes: `send_alert_sms(recipients, title, message, severity) -> int` from Task 1.
- Produces: no new public names. `_bulk_create` and `notify_incoming_spread` now also text.

- [ ] **Step 1: Write the failing tests**: `AlertServicesSmsTestCase(TestCase)` with `@override_settings(SMS_ASYNC=False)` and `@patch('alerts.sms.send_sms', return_value=True)`. Users: an Asuncion farmer with phone `'09123456789'` and an Asuncion admin with phone `'09998887777'`. Hotspot fixture as in `AlertHotspotActiveTestCase.setUp` (`alerts/tests.py`), with the reporter in `barangay='Ising'`, `municipality='ASUNCION'`.
  - `test_storm_warning_is_texted`: `notify_area_weather('ASUNCION', [{'title': 'Storm Warning', 'message': 'Rough weather.', 'severity': 'WARNING'}])` → `send_sms` called once; its numbers include both phones; the text starts with `'OryzaWatch: Storm Warning - '`.
  - `test_high_humidity_is_not_texted`: same with `'High Humidity'` / `'WARNING'` → in-app alerts created, `send_sms` not called.
  - `test_repeat_storm_within_window_not_texted_again`: call the storm `notify_area_weather` twice → `send_sms` called exactly once.
  - `test_report_texts_admin`: `notify_report(hotspot)` → `send_sms` called with `['+639998887777']`.
  - `test_incoming_spread_texts_in_cone_farmer_only`: create a `Farm` for the farmer (as `FarmWeatherMonitorTestCase` in `alerts/tests.py` does); `notify_incoming_spread(hotspot, [farm], [])` → called with `['+639123456789']`. in a separate test, `notify_incoming_spread(hotspot, [], [farm])` (the INFO all-clear) → no text.
  - `test_gateway_failure_keeps_in_app_alert`: `send_sms.side_effect = RuntimeError` → `notify_report(hotspot)` returns ≥1 and the `Alert` row exists.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `../.venv/Scripts/python.exe manage.py test alerts.tests_sms.AlertServicesSmsTestCase -v 2`
Expected: FAIL, because `send_sms` was never called.

- [ ] **Step 3: Hook it in `alerts/services.py`**
  - `from .sms import send_alert_sms`.
  - `_bulk_create`: turn `recipients` into a list first (callers pass QuerySets), save the alerts, then call `send_alert_sms(recipients, title, message, severity)`, and return the created count as before.
  - `notify_incoming_spread`: after each `Alert.objects.create(...)`, call `send_alert_sms([farm.farmer], title, message, severity)` with that alert's values.
  - Add a line to the module docstring: CRITICAL alerts and Storm Warning are also sent by SMS (alerts/sms.py).

- [ ] **Step 4: Run the new tests and the existing alert/analytics tests**

Run: `../.venv/Scripts/python.exe manage.py test alerts analytics -v 2`
Expected: all PASS. With the default `SMS_BACKEND=log` and no phone numbers on existing fixtures, the old tests are unaffected.

- [ ] **Step 5: Commit**

```bash
git add -- alerts/services.py alerts/tests_sms.py
git commit -m "feat(alerts): text urgent alerts via SMS gateway" -- alerts/services.py alerts/tests_sms.py
```

---

### Task 3: Test-SMS command and first real text

**Files:**
- Create: `oryzawatch_backend/alerts/management/commands/send_test_sms.py`
- Test: `oryzawatch_backend/alerts/tests_sms.py` (new `SendTestSmsCommandTestCase`)

**Interfaces:**
- Consumes: `normalize_ph_number`, `mask_number`, `build_sms_text`, `send_sms` from Task 1.
- Produces: `python manage.py send_test_sms <number>`.

- [ ] **Step 1: Write the failing tests** (patch `alerts.management.commands.send_test_sms.send_sms`; use `call_command` with `stdout=StringIO()`):
  - `test_sends_to_normalized_number`: `call_command('send_test_sms', '0912 345 6789')`, mock returns True → called with `['+639123456789']` and text `build_sms_text('Test', 'SMS alerts are working.')`; stdout contains `+63912****789` and the active backend name.
  - `test_invalid_number_errors`: `'12345'` → raises `CommandError`; `send_sms` not called.
  - `test_failed_send_errors`: mock returns False → raises `CommandError` whose message says to check the gateway settings and that the phone app is running.

- [ ] **Step 2: Run them to verify they fail**

Run: `../.venv/Scripts/python.exe manage.py test alerts.tests_sms.SendTestSmsCommandTestCase -v 2`
Expected: `CommandError: Unknown command: 'send_test_sms'`.

- [ ] **Step 3: Implement the command**: a positional `number` argument. It normalizes the number (CommandError if invalid), calls `send_sms` synchronously, prints a success line with the masked number and `settings.SMS_BACKEND`, and raises CommandError on False.

- [ ] **Step 4: Run all alert tests**

Run: `../.venv/Scripts/python.exe manage.py test alerts -v 2`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add -- alerts/management/commands/send_test_sms.py alerts/tests_sms.py
git commit -m "feat(alerts): add send_test_sms command" -- alerts/management/commands/send_test_sms.py alerts/tests_sms.py
```

- [ ] **Step 6: First real text (user + implementer together)**
  1. The user installs **SMS Gateway for Android** on the demo phone (from sms-gate.app or its GitHub releases), grants SMS permission, turns on **Cloud server**, and copies the shown username and password.
  2. The user adds `SMS_BACKEND=smsgate`, `SMS_GATEWAY_USERNAME=...` and `SMS_GATEWAY_PASSWORD=...` to `oryzawatch_backend/.env` (never committed).
  3. Run `../.venv/Scripts/python.exe manage.py send_test_sms <their number>`. Expected: success line, and the text arrives on the phone.
  4. If the gateway rejects the request shape, check the app's API docs (capcom6.github.io/android-sms-gateway) and fix `send_sms` and its test to match. That is the only place the shape lives.

- [ ] **Step 7: End-to-end check**: give a demo farmer and a demo admin real phone numbers, upload a diseased-leaf scan as the farmer, and confirm the admin's phone gets the "Critical Outbreak" text.

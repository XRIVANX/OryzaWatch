"""
SMS alerts. Urgent alerts are texted as well as shown in-app, through an
Android phone running "SMS Gateway for Android" (sms-gate.app), which sends
each text from the phone's own SIM.

Only CRITICAL alerts and Storm Warnings are texted (is_sms_worthy); everything
else stays in-app. The backend is picked by settings.SMS_BACKEND:

  log      - write the text to the server log, send nothing (default)
  smsgate  - POST it to the gateway (cloud relay or the phone on the LAN)

Sending never raises: a failed text is logged and the in-app alert, already
saved by alerts/services.py, is unaffected. Phone numbers are masked in logs.
"""
import logging
import re
import threading

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

# Two GSM-7 SMS parts. Longer texts are trimmed so one alert costs at most two.
MAX_SMS_CHARS = 306

_PH_MOBILE = re.compile(r'^(?:\+?63|0)?(9\d{9})$')


def normalize_ph_number(raw):
    """'09XX...', '9XX...', '639XX...' or '+639XX...' (spaces/dashes ok) ->
    '+639XXXXXXXXX'; anything else -> None."""
    if not raw:
        return None
    match = _PH_MOBILE.match(re.sub(r'[\s-]', '', raw))
    return f'+63{match.group(1)}' if match else None


def mask_number(number):
    """'+639123456789' -> '+63912****789', for logs."""
    return f'{number[:6]}****{number[-3:]}'


def _gsm_safe(text):
    # A long dash is not in the GSM-7 alphabet; one would switch the whole SMS
    # to UCS-2 (70 chars per part), splitting the alert into several texts.
    return text.replace('—', '-').replace('–', '-')


def build_sms_text(title, message):
    text = _gsm_safe(f'OryzaWatch: {title} - {message}')
    if len(text) > MAX_SMS_CHARS:
        text = text[:MAX_SMS_CHARS - 3] + '...'
    return text


def is_sms_worthy(title, severity):
    return severity == 'CRITICAL' or title == 'Storm Warning'


def _masked(numbers):
    return ', '.join(mask_number(n) for n in numbers)


def _send_via_smsgate(phone_numbers, text):
    username = settings.SMS_GATEWAY_USERNAME
    password = settings.SMS_GATEWAY_PASSWORD
    if not username or not password:
        logger.error('SMS not sent: SMS_GATEWAY_USERNAME / SMS_GATEWAY_PASSWORD are not set.')
        return False

    url = settings.SMS_GATEWAY_URL.rstrip('/') + '/message'
    try:
        response = requests.post(
            url,
            auth=(username, password),
            json={'textMessage': {'text': text}, 'phoneNumbers': phone_numbers},
            timeout=settings.SMS_TIMEOUT_SECONDS,
        )
    except requests.RequestException as exc:
        logger.error('SMS to %s failed: gateway unreachable (%s).', _masked(phone_numbers), type(exc).__name__)
        return False

    if 200 <= response.status_code < 300:
        logger.info('SMS to %s accepted by gateway.', _masked(phone_numbers))
        return True
    logger.error('SMS to %s rejected by gateway: HTTP %s.', _masked(phone_numbers), response.status_code)
    return False


def send_sms(phone_numbers, text):
    """Send one text to already-normalized numbers. True if the backend
    accepted it. Never raises."""
    backend = settings.SMS_BACKEND
    if backend == 'log':
        logger.info('SMS (log only) to %s: %s', _masked(phone_numbers), text)
        return True
    if backend == 'smsgate':
        return _send_via_smsgate(phone_numbers, text)
    logger.error('SMS not sent: unknown SMS_BACKEND %r.', backend)
    return False


def _send_quietly(phone_numbers, text):
    try:
        send_sms(phone_numbers, text)
    except Exception:
        logger.exception('SMS send crashed.')


def send_alert_sms(recipients, title, message, severity):
    """Text an alert to its recipients if it is SMS-worthy. Each valid phone
    number gets it once. Returns how many numbers were queued. Never raises."""
    try:
        if not is_sms_worthy(title, severity):
            return 0

        numbers = []
        for user in recipients:
            number = normalize_ph_number(user.phone_number)
            if number is None:
                if user.phone_number:
                    logger.warning('SMS skipped for user %s: invalid phone number.', user.pk)
                continue
            if number not in numbers:
                numbers.append(number)

        if not numbers:
            return 0

        text = build_sms_text(title, message)
        if settings.SMS_ASYNC:
            threading.Thread(target=_send_quietly, args=(numbers, text), daemon=True).start()
        else:
            _send_quietly(numbers, text)
        return len(numbers)
    except Exception:
        logger.exception('SMS for alert %r could not be queued.', title)
        return 0

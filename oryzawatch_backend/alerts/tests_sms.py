"""Tests for SMS alerts (alerts/sms.py and its hooks in alerts/services.py)."""
from unittest.mock import MagicMock, patch

import requests
from django.test import SimpleTestCase, TestCase, override_settings

from users.models import User
from .sms import (
    build_sms_text,
    is_sms_worthy,
    mask_number,
    normalize_ph_number,
    send_alert_sms,
    send_sms,
)


class NormalizePhNumberTestCase(SimpleTestCase):
    def test_accepted_formats_become_plus63(self):
        for raw in ['09123456789', '9123456789', '639123456789', '+639123456789',
                    '0912 345 6789', '0912-345-6789']:
            with self.subTest(raw=raw):
                self.assertEqual(normalize_ph_number(raw), '+639123456789')

    def test_invalid_numbers_are_none(self):
        for raw in [None, '', '12345', '0812345678', '+14155550100', 'abc09123456789']:
            with self.subTest(raw=raw):
                self.assertIsNone(normalize_ph_number(raw))


class SmsTextTestCase(SimpleTestCase):
    def test_mask_number(self):
        self.assertEqual(mask_number('+639123456789'), '+63912****789')

    def test_build_sms_text_format(self):
        self.assertEqual(
            build_sms_text('Storm Warning', 'Rough weather.'),
            'OryzaWatch: Storm Warning - Rough weather.',
        )

    def test_build_sms_text_replaces_long_dashes(self):
        text = build_sms_text(
            'Critical Outbreak',
            'Rice Blast Detected in Brgy. Ising — quarantine measures recommended.',
        )
        self.assertNotIn('—', text)
        self.assertIn('- quarantine', text)

    def test_build_sms_text_trims_to_two_parts(self):
        text = build_sms_text('Incoming Outbreak Warning', 'x' * 500)
        self.assertEqual(len(text), 306)
        self.assertTrue(text.endswith('...'))


class IsSmsWorthyTestCase(SimpleTestCase):
    def test_urgent_alerts_are_worthy(self):
        self.assertTrue(is_sms_worthy('Critical Outbreak', 'CRITICAL'))
        self.assertTrue(is_sms_worthy('Incoming Outbreak Warning', 'CRITICAL'))
        self.assertTrue(is_sms_worthy('Storm Warning', 'WARNING'))

    def test_other_alerts_are_not_worthy(self):
        self.assertFalse(is_sms_worthy('High Humidity', 'WARNING'))
        self.assertFalse(is_sms_worthy('Wind Direction Change', 'INFO'))
        self.assertFalse(is_sms_worthy('Spread Forecast — You Are Clear', 'INFO'))


GATEWAY = dict(
    SMS_BACKEND='smsgate',
    SMS_GATEWAY_URL='https://gw.test/3rdparty/v1/',
    SMS_GATEWAY_USERNAME='u',
    SMS_GATEWAY_PASSWORD='p',
    SMS_TIMEOUT_SECONDS=10,
)


@patch('alerts.sms.requests.post')
class SendSmsTestCase(SimpleTestCase):
    @override_settings(SMS_BACKEND='log')
    def test_log_backend_sends_nothing(self, mock_post):
        with self.assertLogs('alerts.sms', 'INFO') as logs:
            self.assertTrue(send_sms(['+639123456789'], 'hi'))
        mock_post.assert_not_called()
        output = '\n'.join(logs.output)
        self.assertIn('+63912****789', output)
        self.assertNotIn('+639123456789', output)

    @override_settings(**GATEWAY)
    def test_smsgate_posts_to_gateway(self, mock_post):
        mock_post.return_value = MagicMock(status_code=202)
        self.assertTrue(send_sms(['+639123456789'], 'hi'))
        mock_post.assert_called_once_with(
            'https://gw.test/3rdparty/v1/message',
            auth=('u', 'p'),
            json={'textMessage': {'text': 'hi'}, 'phoneNumbers': ['+639123456789']},
            timeout=10,
        )

    @override_settings(**GATEWAY)
    def test_smsgate_http_error_returns_false(self, mock_post):
        mock_post.return_value = MagicMock(status_code=401)
        with self.assertLogs('alerts.sms', 'ERROR'):
            self.assertFalse(send_sms(['+639123456789'], 'hi'))

    @override_settings(**GATEWAY)
    def test_smsgate_network_error_returns_false(self, mock_post):
        mock_post.side_effect = requests.ConnectionError('down')
        with self.assertLogs('alerts.sms', 'ERROR'):
            self.assertFalse(send_sms(['+639123456789'], 'hi'))

    @override_settings(**{**GATEWAY, 'SMS_GATEWAY_USERNAME': ''})
    def test_smsgate_missing_credentials_makes_no_request(self, mock_post):
        with self.assertLogs('alerts.sms', 'ERROR'):
            self.assertFalse(send_sms(['+639123456789'], 'hi'))
        mock_post.assert_not_called()


def _user(username, phone, **extra):
    return User.objects.create_user(
        username=username, password='Password123!', phone_number=phone, **extra)


@override_settings(SMS_ASYNC=False)
@patch('alerts.sms.send_sms', return_value=True)
class SendAlertSmsTestCase(TestCase):
    def test_texts_valid_numbers_once_each(self, mock_send):
        users = [
            _user('a', '09123456789'),
            _user('b', '+639123456789'),  # same phone as 'a'
            _user('c', '09998887777'),
            _user('d', None),
            _user('e', '123'),
        ]
        with self.assertLogs('alerts.sms', 'WARNING'):  # the '123' number is skipped
            queued = send_alert_sms(users, 'Storm Warning', 'Rough weather.', 'WARNING')
        self.assertEqual(queued, 2)
        mock_send.assert_called_once_with(
            ['+639123456789', '+639998887777'],
            build_sms_text('Storm Warning', 'Rough weather.'),
        )

    def test_not_worthy_sends_nothing(self, mock_send):
        users = [_user('a', '09123456789')]
        self.assertEqual(send_alert_sms(users, 'High Humidity', 'Humid.', 'WARNING'), 0)
        mock_send.assert_not_called()

    def test_no_valid_numbers_sends_nothing(self, mock_send):
        users = [_user('a', ''), _user('b', None)]
        self.assertEqual(send_alert_sms(users, 'Storm Warning', 'Rough.', 'WARNING'), 0)
        mock_send.assert_not_called()

    def test_send_failure_never_raises(self, mock_send):
        mock_send.side_effect = RuntimeError('boom')
        users = [_user('a', '09123456789')]
        with self.assertLogs('alerts.sms', 'ERROR'):
            send_alert_sms(users, 'Storm Warning', 'Rough.', 'WARNING')  # must not raise

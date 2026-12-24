"""Tests for SMS alerts (alerts/sms.py and its hooks in alerts/services.py)."""
from unittest.mock import MagicMock, patch

import requests
from django.core.cache import cache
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
    SMS_GATEWAY_URL='https://gw.test/3rdparty/v1/messages',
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
            'https://gw.test/3rdparty/v1/messages',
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
    def setUp(self):
        cache.clear()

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


STORM = {'title': 'Storm Warning', 'message': 'Rough weather.', 'severity': 'WARNING'}


@override_settings(SMS_ASYNC=False)
@patch('alerts.sms.send_sms', return_value=True)
class AlertServicesSmsTestCase(TestCase):
    """Urgent alerts created in alerts/services.py are also texted."""

    def setUp(self):
        cache.clear()
        from analytics.models import DiseaseHotspot
        from diagnostics.models import LeafScan
        self.farmer = _user('smsfarmer', '09123456789', role='FARMER',
                            municipality='ASUNCION', barangay='Ising')
        self.admin = _user('smsadmin', '09998887777', role='MAO_ADMIN',
                           municipality='ASUNCION', barangay='Ising')
        scan = LeafScan.objects.create(
            reporter=self.farmer, image='leaf_scans/x.jpg', detected_disease='BLAST',
            confidence_score=0.9, latitude='7.000000', longitude='125.000000')
        self.hotspot = DiseaseHotspot.objects.create(
            scan=scan, status='CRITICAL', temperature=30.0, humidity=80.0,
            wind_speed=5.0, wind_direction_deg=45, wind_cardinal='NE')

    def test_storm_warning_is_texted(self, mock_send):
        from .services import notify_area_weather
        notify_area_weather('ASUNCION', [STORM])
        mock_send.assert_called_once()
        numbers, text = mock_send.call_args.args
        self.assertCountEqual(numbers, ['+639123456789', '+639998887777'])
        self.assertTrue(text.startswith('OryzaWatch: Storm Warning - '))

    def test_high_humidity_is_not_texted(self, mock_send):
        from .services import notify_area_weather
        created = notify_area_weather(
            'ASUNCION', [{'title': 'High Humidity', 'message': 'Humid.', 'severity': 'WARNING'}])
        self.assertEqual(created, 2)
        mock_send.assert_not_called()

    def test_repeat_storm_within_window_not_texted_again(self, mock_send):
        from .services import notify_area_weather
        notify_area_weather('ASUNCION', [STORM])
        notify_area_weather('ASUNCION', [STORM])
        self.assertEqual(mock_send.call_count, 1)

    def test_report_texts_admin(self, mock_send):
        from .services import notify_report
        notify_report(self.hotspot)
        mock_send.assert_called_once()
        self.assertEqual(mock_send.call_args.args[0], ['+639998887777'])

    def _farm(self):
        from farms.models import Farm
        return Farm.objects.create(
            farmer=self.farmer, latitude='7.450000', longitude='125.570000', size_hectares=1.0)

    def test_incoming_spread_texts_in_cone_farmer(self, mock_send):
        from .services import notify_incoming_spread
        notify_incoming_spread(self.hotspot, [self._farm()], [])
        mock_send.assert_called_once()
        self.assertEqual(mock_send.call_args.args[0], ['+639123456789'])

    def test_incoming_spread_all_clear_is_not_texted(self, mock_send):
        from .services import notify_incoming_spread
        notify_incoming_spread(self.hotspot, [], [self._farm()])
        mock_send.assert_not_called()

    def test_gateway_failure_keeps_in_app_alert(self, mock_send):
        from .models import Alert
        from .services import notify_report
        mock_send.side_effect = RuntimeError('gateway down')
        with self.assertLogs('alerts.sms', 'ERROR'):
            created = notify_report(self.hotspot)
        self.assertGreaterEqual(created, 1)
        self.assertTrue(Alert.objects.filter(recipient=self.admin, title='Critical Outbreak').exists())


@patch('alerts.management.commands.send_test_sms.send_sms')
class SendTestSmsCommandTestCase(SimpleTestCase):
    def _run(self, number):
        from io import StringIO
        from django.core.management import call_command
        out = StringIO()
        call_command('send_test_sms', number, stdout=out)
        return out.getvalue()

    @override_settings(SMS_BACKEND='log')
    def test_sends_to_normalized_number(self, mock_send):
        mock_send.return_value = True
        output = self._run('0912 345 6789')
        mock_send.assert_called_once_with(
            ['+639123456789'], build_sms_text('Test', 'SMS alerts are working.'))
        self.assertIn('+63912****789', output)
        self.assertIn('log', output)

    def test_invalid_number_errors(self, mock_send):
        from django.core.management.base import CommandError
        with self.assertRaises(CommandError):
            self._run('12345')
        mock_send.assert_not_called()

    def test_failed_send_errors(self, mock_send):
        from django.core.management.base import CommandError
        mock_send.return_value = False
        with self.assertRaisesRegex(CommandError, 'gateway settings'):
            self._run('09123456789')


class SmsReviewFixesTestCase(TestCase):
    """Fixes from the whole-branch review."""

    def setUp(self):
        cache.clear()

    def test_sms_info_logs_are_visible(self):
        # The 'log' backend writes at INFO; it must actually reach the console.
        import logging
        self.assertTrue(logging.getLogger('alerts.sms').isEnabledFor(logging.INFO))

    @override_settings(SMS_ASYNC=True)
    @patch('alerts.sms.threading.Thread')
    def test_background_thread_is_not_daemon(self, mock_thread):
        # check_weather exits right after creating alerts; a daemon thread
        # would be killed before the gateway POST finished.
        send_alert_sms([_user('a', '09123456789')], 'Storm Warning', 'Rough.', 'WARNING')
        self.assertIs(mock_thread.call_args.kwargs['daemon'], False)

    @override_settings(SMS_ASYNC=False)
    @patch('alerts.sms.send_sms', return_value=True)
    def test_same_alert_to_same_number_is_throttled(self, mock_send):
        user = _user('a', '09123456789')
        send_alert_sms([user], 'Critical Outbreak', 'Blast in Ising.', 'CRITICAL')
        with self.assertLogs('alerts.sms', 'WARNING'):
            queued = send_alert_sms([user], 'Critical Outbreak', 'Blast in Ising.', 'CRITICAL')
        self.assertEqual(queued, 0)
        self.assertEqual(mock_send.call_count, 1)

    @override_settings(SMS_ASYNC=False, SMS_MAX_PER_HOUR=2)
    @patch('alerts.sms.send_sms', return_value=True)
    def test_hourly_cap_stops_sending(self, mock_send):
        users = [_user(f'u{i}', f'0912345678{i}') for i in range(3)]
        with self.assertLogs('alerts.sms', 'WARNING'):
            queued = send_alert_sms(users, 'Storm Warning', 'Rough.', 'WARNING')
        self.assertEqual(queued, 2)
        mock_send.assert_called_once_with(
            ['+639123456780', '+639123456781'], build_sms_text('Storm Warning', 'Rough.'))

    @override_settings(**{**GATEWAY, 'SMS_GATEWAY_URL': 'http://192.168.1.5:8080/message'})
    @patch('alerts.sms.requests.post')
    def test_plain_http_lan_gateway_warns(self, mock_post):
        mock_post.return_value = MagicMock(status_code=202)
        with self.assertLogs('alerts.sms', 'WARNING') as logs:
            send_sms(['+639123456789'], 'hi')
        self.assertTrue(any('unencrypted' in line for line in logs.output))

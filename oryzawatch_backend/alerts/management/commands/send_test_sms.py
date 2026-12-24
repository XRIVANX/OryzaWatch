"""
Send one test text, to check the SMS gateway setup before relying on it:

    python manage.py send_test_sms 09XXXXXXXXX

Uses whatever SMS_BACKEND is set in .env (log = only writes to the log).
"""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from alerts.sms import build_sms_text, mask_number, normalize_ph_number, send_sms


class Command(BaseCommand):
    help = 'Send one test SMS to check the SMS alert setup.'

    def add_arguments(self, parser):
        parser.add_argument('number', help='Philippine mobile number, e.g. 09123456789')

    def handle(self, *args, **options):
        number = normalize_ph_number(options['number'])
        if number is None:
            raise CommandError(
                'Not a Philippine mobile number. Use 09XXXXXXXXX or +639XXXXXXXXX.')

        backend = settings.SMS_BACKEND
        if not send_sms([number], build_sms_text('Test', 'SMS alerts are working.')):
            raise CommandError(
                'The test SMS was not sent. Check the gateway settings in .env '
                '(SMS_BACKEND, SMS_GATEWAY_URL, SMS_GATEWAY_USERNAME, SMS_GATEWAY_PASSWORD) '
                'and that the SMS Gateway app is running on the phone.')

        self.stdout.write(self.style.SUCCESS(
            f'Test SMS to {mask_number(number)} handed to the "{backend}" backend.'))

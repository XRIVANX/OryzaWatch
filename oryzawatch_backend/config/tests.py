from django.conf import settings
from django.test import SimpleTestCase, TestCase

from config.hosts import local_ipv4_addresses, web_origins


class HostAndCorsSettingsTestCase(TestCase):
    """The API answers only to this machine's own names/IPs, and only this
    project's own web pages may call it from a browser."""

    def test_no_wildcard_host_or_origin(self):
        self.assertNotIn('*', settings.ALLOWED_HOSTS)
        self.assertFalse(getattr(settings, 'CORS_ALLOW_ALL_ORIGINS', False))
        self.assertFalse(getattr(settings, 'CORS_ALLOW_CREDENTIALS', False))

    def test_local_names_and_lan_ips_are_allowed(self):
        for host in ('127.0.0.1', 'localhost', '10.0.2.2'):
            self.assertIn(host, settings.ALLOWED_HOSTS)
        for ip in local_ipv4_addresses():
            self.assertIn(ip, settings.ALLOWED_HOSTS)

    def test_forged_host_header_is_rejected(self):
        resp = self.client.get('/api/auth/admin-exists/', HTTP_HOST='evil.example')
        self.assertEqual(resp.status_code, 400)

    def test_cors_allows_own_web_app_only(self):
        url = '/api/auth/admin-exists/'
        ok = self.client.get(url, HTTP_ORIGIN='http://localhost:5173')
        self.assertEqual(ok.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173')

        bad = self.client.get(url, HTTP_ORIGIN='https://evil.example')
        self.assertNotIn('Access-Control-Allow-Origin', bad.headers)


class HostHelpersTestCase(SimpleTestCase):
    def test_local_ipv4_addresses_are_real_addresses(self):
        for ip in local_ipv4_addresses():
            self.assertRegex(ip, r'^\d+\.\d+\.\d+\.\d+$')
            self.assertNotEqual(ip, '0.0.0.0')

    def test_web_origins_pairs_every_host_with_every_web_port(self):
        self.assertEqual(
            web_origins(['localhost', '192.168.1.13'], ['5173', '3000']),
            ['http://localhost:5173', 'http://localhost:3000',
             'http://192.168.1.13:5173', 'http://192.168.1.13:3000'],
        )

    def test_web_origins_skips_wildcards_and_dotted_domains(self):
        self.assertEqual(web_origins(['*', '.example.com', 'localhost'], ['5173']),
                         ['http://localhost:5173'])

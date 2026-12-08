"""
Helpers for ALLOWED_HOSTS / CORS in settings.py.

The phone reaches Django on the PC's Wi-Fi IP, which changes from network to
network. Rather than allowing every Host header ('*'), settings.py allows this
machine's own adapter IPs, detected when the server starts. Restart
runserver after switching Wi-Fi so the new IP is picked up.
"""
import socket


def local_ipv4_addresses() -> list[str]:
    """IPv4 addresses of this machine's own network adapters."""
    addrs: set[str] = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addrs.add(str(info[4][0]))
    except OSError:
        pass
    # The adapter that carries the default route, in case the hostname lookup
    # missed it. Connecting a UDP socket sends no packet.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(('10.255.255.255', 1))
            addrs.add(probe.getsockname()[0])
    except OSError:
        pass
    addrs.discard('0.0.0.0')
    return sorted(addrs)


def web_origins(hosts, ports) -> list[str]:
    """http://host:port for every concrete host and web-app port."""
    return [
        f'http://{host}:{port}'
        for host in hosts
        if host != '*' and not host.startswith('.')
        for port in ports
    ]

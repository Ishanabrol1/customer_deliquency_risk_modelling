"""Security utilities: SSRF protection, sliding-window rate limiting, and optional API key guard."""
import ipaddress
import os
import socket
import threading
import time
from collections import defaultdict, deque
from typing import Deque, Dict, Optional
from urllib.parse import urlparse

from fastapi import HTTPException, Request


def _is_disallowed_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_webhook_url(raw_url: str) -> str:
    """Validate outbound webhook URL and block SSRF targets (loopback, RFC1918, metadata IPs)."""
    url = raw_url.strip()
    parsed = urlparse(url)
    allow_http = os.getenv("ALLOW_INSECURE_WEBHOOKS", "").lower() == "true"

    if parsed.scheme not in (("https", "http") if allow_http else ("https",)):
        raise ValueError(
            "Webhook URL must use HTTPS (set ALLOW_INSECURE_WEBHOOKS=true only for local testing)"
        )
    if not parsed.hostname:
        raise ValueError("Webhook URL must contain a valid hostname")

    hostname = parsed.hostname.lower()
    if hostname in {"localhost", "metadata.google.internal"}:
        raise ValueError(f"Blocked internal/metadata webhook host: {hostname}")

    try:
        addr_info = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise ValueError(f"Could not resolve webhook host '{hostname}': {exc}")

    for info in addr_info:
        ip_str = info[4][0]
        if _is_disallowed_ip(ip_str):
            raise ValueError(f"Blocked non-public IP target for webhook host '{hostname}' ({ip_str})")

    return url


class SlidingWindowRateLimiter:
    """Thread-safe per-IP sliding-window rate limiter."""

    def __init__(self, limit_per_minute: Optional[int] = None) -> None:
        self.limit = limit_per_minute or int(os.getenv("RATE_LIMIT_PER_MIN", "60"))
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, client_key: str) -> None:
        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            q = self._hits[client_key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= self.limit:
                raise HTTPException(
                    status_code=429,
                    detail="Rate limit exceeded. Please wait before sending more requests.",
                    headers={"Retry-After": "60"},
                )
            q.append(now)


def require_admin_key_if_configured(request: Request) -> None:
    """If ADMIN_API_KEY is set in env, enforce X-API-Key on mutating admin routes."""
    expected = os.getenv("ADMIN_API_KEY", "").strip()
    if not expected:
        return
    provided = (request.headers.get("X-API-Key") or "").strip()
    if provided != expected:
        raise HTTPException(status_code=401, detail="Valid X-API-Key header required")

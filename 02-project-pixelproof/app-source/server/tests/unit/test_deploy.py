"""Static invariants of deploy/ (systemd unit and Caddyfile) that the server's
security relies on. These files cannot be exercised on a laptop, so the
properties are pinned here instead."""

from __future__ import annotations

import re
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[3] / "deploy"
UNIT = (DEPLOY / "pixelproof.service").read_text()
CADDY = (DEPLOY / "Caddyfile").read_text()


def _unit_values(key: str) -> list[str]:
    return [m.group(1).strip() for m in re.finditer(rf"(?m)^{key}=(.*)$", UNIT)]


def _exec_start() -> str:
    m = re.search(r"(?ms)^ExecStart=(.*?)(?<!\\)\n", UNIT)
    assert m
    return m.group(1).replace("\\\n", " ")


def test_working_directory_is_not_writable_by_the_service():
    """uvicorn puts its --app-dir (default: the working directory) first on
    sys.path. A WorkingDirectory the service can write to lets anything running
    as `pixelproof` plant `app/` or `fastapi.py` there and have it imported
    instead of the root-owned venv on the next restart."""
    (wd,) = _unit_values("WorkingDirectory")
    writable = " ".join(_unit_values("ReadWritePaths")).split()
    assert writable, "ReadWritePaths must be set"
    for path in writable:
        assert not (wd == path or wd.startswith(path.rstrip("/") + "/")), (wd, path)
    app_dir = re.search(r"--app-dir\s+(\S+)", _exec_start())
    if app_dir:
        assert not any(app_dir.group(1).startswith(p) for p in writable)


def test_uvicorn_flags_that_the_app_relies_on():
    cmd = _exec_start()
    for flag in (
        "--host 127.0.0.1",
        "--workers 1",
        "--no-access-log",
        "--no-proxy-headers",
        "--no-server-header",
    ):
        assert flag in cmd, flag


def test_caddy_gates_dev_mail_to_loopback_and_logs_nothing():
    assert re.search(r"@devmail path /dev/mail /dev/mail/\*", CADDY)
    assert re.search(r"respond @remote 404", CADDY)
    assert re.search(r"@remote not remote_ip 127\.0\.0\.1/32 ::1/128", CADDY)
    site = CADDY.split("https://{$PXP_HOST}", 1)[1]
    # No `log` directive in the site block: request lines would carry Photo IDs.
    assert not re.search(r"(?m)^\s*log\b", site)
    assert re.search(r"max_size\s+32KB", site)
    # Only /v1/* and the gated /dev/mail reach uvicorn.
    assert site.count("reverse_proxy 127.0.0.1:8000") == 2


def test_service_egress_is_limited_to_loopback_and_smtp():
    """Email codes need outbound SMTP, so the unit no longer denies all IP
    traffic; pixelproof-egress.nft must take over without touching other rules."""
    assert "IPAddressDeny=any" not in _unit_values("IPAddressDeny")
    # Requires, so a rule that failed to load (or was stopped) stops the registry.
    assert "pixelproof-egress.service" in " ".join(_unit_values("Requires"))
    nft = (DEPLOY / "pixelproof-egress.nft").read_text()
    lines = (ln.strip() for ln in nft.splitlines())
    rules = [ln for ln in lines if ln and not ln.startswith("#")]
    assert "flush ruleset" not in nft
    # Loopback only for replies to Caddy and the resolver stub: not Caddy's admin
    # API (localhost:2019) or anything else local.
    assert 'meta skuid "pixelproof" oifname "lo" ip saddr 127.0.0.1 tcp sport 8000 accept' in rules
    assert (
        'meta skuid "pixelproof" ip daddr 127.0.0.53 meta l4proto { tcp, udp } th dport 53 accept'
        in rules
    )
    assert not any(r.endswith('oifname "lo" accept') for r in rules)
    assert 'meta skuid "pixelproof" meta nfproto ipv4 tcp dport 587 accept' in rules
    assert rules[-3] == 'meta skuid "pixelproof" counter reject'
    # DNS only to the systemd-resolved stub, never directly to outside servers.
    assert all("ip daddr 127.0.0.53" in r for r in rules if "dport 53" in r)
    egress_unit = (DEPLOY / "pixelproof-egress.service").read_text()
    assert "ExecStart=/usr/sbin/nft -f /etc/pixelproof/egress.nft" in egress_unit
    assert "PartOf=nftables.service" in egress_unit


def test_caddy_admin_api_is_off():
    assert re.search(r"(?m)^\s*admin off\s*$", CADDY)

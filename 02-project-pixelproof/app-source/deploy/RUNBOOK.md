# PixelProof VM runbook

How to install the PixelProof registry on a clean, offline Linux VM. The setup
is Caddy for TLS on port 443, uvicorn on 127.0.0.1:8000 under systemd, SQLite
in `/var/lib/pixelproof`, and the `pxp-admin` CLI run over SSH. The only
outbound traffic the VM needs is SMTP submission (TCP 587) to the mail provider
that sends the sign-up codes, plus DNS; section 4b limits the service to exactly
that. All downloads happen on a connected build machine and are copied across.

> **Current production (demo VM `course-vm`) runs with Docker, not this native
> install:** see `deploy/docker/README.md`. This runbook stays the reference for
> a systemd install, and its sections 4b (email and egress), 7 (Caddy) and 9
> (backups) explain settings both setups share.

Paths used below:

| Path | What |
| --- | --- |
| `/opt/pixelproof/venv` | Python 3.12 virtualenv (root-owned, read-only to the service) |
| `/opt/pixelproof/wheels` | Hash-pinned wheel folder copied from the build machine |
| `/etc/pixelproof/env` | Secrets and settings (root:root, 600), from `deploy/env.example` |
| `/opt/pixelproof` | Service WorkingDirectory (root-owned; never the writable data folder, because uvicorn imports from it first) |
| `/var/lib/pixelproof/pixelproof.db` | Database (pixelproof:pixelproof, 600) |
| `/var/lib/pixelproof/backups` | Nightly backups, 7 kept |
| `/srv/pixelproof/download` | Signed APK + `SHA256SUMS`, served at `/download/` |
| `/etc/caddy/Caddyfile`, `/etc/caddy/caddy.env` | Proxy config and `PXP_HOST` |

## 1. On the build machine (connected)

The target is x86_64 Linux with CPython 3.12. Change `--platform` for arm64 VMs
(`manylinux_2_28_aarch64`).

```sh
cd server
uv build --wheel -o dist .                       # dist/pixelproof_server-1.0.0-py3-none-any.whl

rm -rf wheels && mkdir wheels
cp dist/pixelproof_server-*.whl wheels/
python3.12 -m pip download --require-hashes --only-binary=:all: \
  --platform manylinux_2_28_x86_64 --platform manylinux2014_x86_64 \
  --implementation cp --python-version 3.12 \
  -r requirements.lock -d wheels

# Pin our own wheel by hash as well, so the VM install is fully hash-checked.
cp requirements.lock wheels/requirements.vm.lock
printf 'pixelproof-server==1.0.0 \\\n    --hash=sha256:%s\n' \
  "$(sha256sum wheels/pixelproof_server-*.whl | cut -d' ' -f1)" >> wheels/requirements.vm.lock

# Scan exactly what ships (Must: no high or critical).
pip-audit -r requirements.lock --require-hashes

# Caddy: one static binary (https://caddyserver.com/download), checksum verified.
# Also copy: deploy/Caddyfile, deploy/pixelproof.service, deploy/env.example,
# server/scripts/smoke.py, the signed APK and its SHA256SUMS.
tar czf pixelproof-bundle.tgz wheels ../deploy scripts/smoke.py caddy
```

Copy `pixelproof-bundle.tgz` to the VM (scp or USB).

## 2. Base system (VM, as root)

```sh
apt-get install -y python3.12 python3.12-venv sqlite3 ufw   # from the local mirror / ISO

useradd --system --home /var/lib/pixelproof --shell /usr/sbin/nologin pixelproof
install -d -o pixelproof -g pixelproof -m 700 /var/lib/pixelproof /var/lib/pixelproof/backups
install -d -o root -g root -m 755 /opt/pixelproof /srv/pixelproof/download
install -d -o root -g root -m 700 /etc/pixelproof

ufw default deny incoming
ufw allow 443/tcp
ufw limit 22/tcp            # key-only SSH: PasswordAuthentication no in sshd_config
ufw enable
```

Keep `/var/lib/pixelproof` on the encrypted disk.

## 3. Install the server from the wheel folder

```sh
tar xzf pixelproof-bundle.tgz -C /root/bundle
cp -r /root/bundle/wheels /opt/pixelproof/wheels
python3.12 -m venv /opt/pixelproof/venv
/opt/pixelproof/venv/bin/pip install --no-index --find-links /opt/pixelproof/wheels \
  --require-hashes -r /opt/pixelproof/wheels/requirements.vm.lock
ln -sf /opt/pixelproof/venv/bin/pxp-admin /usr/local/bin/pxp-admin
```

`--no-index --require-hashes` means pip installs only the copied wheels, and
only when every hash matches.

## 4. Configure

```sh
install -o root -g root -m 600 /root/bundle/deploy/env.example /etc/pixelproof/env
for k in OTP_HMAC_KEY EMAIL_PEPPER IP_HASH_SALT; do
  sed -i "s|^$k=.*|$k=$(openssl rand -hex 32)|" /etc/pixelproof/env
done
vi /etc/pixelproof/env      # ENV, ALLOWED_EMAIL_DOMAINS, MOCK_MAIL, SMTP_*, ALLOWED_HOSTS=<VM IP>,127.0.0.1
```

Back up `EMAIL_PEPPER` separately (on paper or in a password manager). Without
it, existing addresses cannot be recognised, so recovery stops working.

`ALLOWED_EMAIL_DOMAINS` is required (demo: `iiitd.ac.in`). Production must use
`MOCK_MAIL=0` and SMTP settings: the service refuses to start when `MOCK_MAIL=1`
is combined with `ENV=production`, or when production has no SMTP settings.

## 4b. Email for sign-up codes (SMTP)

The registry mails each 6-digit code itself, through an ordinary mailbox used
only for this (demo: a dedicated Gmail account).

1. In that Google account: Security → turn on **2-Step Verification** (add a
   phone number or an authenticator app; a passkey alone does not unlock the next
   step), then **myaccount.google.com/apppasswords** → create one named
   `pixelproof-vm`. Google shows 16 letters once. The account's normal password
   does not work for SMTP.
2. Put it in `/etc/pixelproof/env` with an editor (never on a command line, where
   it lands in shell history and `ps`), without the spaces:

   ```sh
   vi /etc/pixelproof/env
   # ENV=production
   # MOCK_MAIL=0
   # SMTP_HOST=smtp.gmail.com
   # SMTP_PORT=587
   # SMTP_USER=pixelproof.demo@gmail.com
   # SMTP_PASSWORD=<16 letters>
   ```

   The file stays `root:root 600`. If the password leaks, revoke just that app
   password in the Google account and create a new one.
3. Limit outbound traffic for the service user to loopback and SMTP (the unit
   cannot filter by port; see the comment in `pixelproof.service`). The rule is
   its own nftables table, loaded by its own unit. It never runs `flush ruleset`
   (as `nft -f /etc/nftables.conf` would on Debian/Ubuntu), so ufw and Docker
   rules are left alone:

   ```sh
   resolvectl status >/dev/null && echo "systemd-resolved: DNS goes over lo"   # required, see below
   install -o root -g root -m 644 /root/bundle/deploy/pixelproof-egress.nft /etc/pixelproof/egress.nft
   install -m 644 /root/bundle/deploy/pixelproof-egress.service /etc/systemd/system/
   systemctl daemon-reload && systemctl enable --now pixelproof-egress
   nft list table inet pxp_egress
   # allowed:  sudo -u pixelproof python3 -c "import socket; socket.create_connection(('smtp.gmail.com', 587), 5)"
   # refused:  sudo -u pixelproof python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), 5)"
   # refused:  sudo -u pixelproof python3 -c "import socket; socket.create_connection(('1.1.1.1', 53), 5)"
   ```

   * On loopback the service user may only answer Caddy (from `127.0.0.1:8000`)
     and query systemd-resolved's `127.0.0.53` stub. Caddy's admin API is off
     (`admin off` in the Caddyfile) and unreachable anyway, so a compromised
     registry cannot reconfigure Caddy to proxy elsewhere. Without
     systemd-resolved, replace the stub address with your resolver's.
   * Direct DNS to other servers is refused. Residual risk: queries through the
     stub are still resolved recursively, so DNS tunnelling through it (e.g.
     lookups of `<data>.attacker.example`) is not prevented.
   * `pixelproof.service` has `Requires=pixelproof-egress.service`: if the rule
     fails to load, or someone stops it (which deletes the table), the registry
     stops too instead of running unfiltered. `systemctl restart nftables` flushes
     every table; `PartOf=nftables.service` reloads this one right after.
   * TCP 587 is allowed to any IPv4 address, because the mail provider's
     addresses change. Residual risk: code running as `pixelproof` after a
     compromise could still reach some other host on port 587. Everything else,
     and all IPv6, is refused. The VM has no IPv6 route, so the server uses IPv4
     for SMTP anyway.
   * Docker deployment (`deploy/docker/pxp.sh`, host networking): the container
     runs as uid 10001, which has no name on the host. Use the same file with
     `meta skuid 10001` in place of `meta skuid "pixelproof"`. `pxp.sh` does not
     install it; changing the host firewall is the operator's call.
4. Limits that protect the mailbox from being used for spam: only
   `ALLOWED_EMAIL_DOMAINS` addresses get mail; 3 codes per address per hour (30 s
   apart); 10 requests per IP per hour (x5 with `RATE_LIMIT_PROFILE=demo`); 200
   per hour and 400 per day in total (Gmail allows about 500 a day; counted in the
   database, so a restart does not reset them). Known trade-off: the total caps
   need no real mailbox to fill, so a determined attacker with a few IPs can
   block new sign-ups and recoveries for up to a day; existing accounts keep
   working. `RATE_LIMIT_PROFILE=normal` (no x5) makes that harder but may limit
   a classroom behind one Wi-Fi address. Failed sends
   appear in the journal as `mail delivery failed: auth|connection|tls|refused|...`
   without the address.

## 5. Create the database (migrations are never run at app start)

```sh
sudo -u pixelproof pxp-admin --db /var/lib/pixelproof/pixelproof.db migrate
# -> schema version 0 -> 2
```

Upgrading an existing database: take a backup first (`pxp-admin backup`, section
9). Migration 0002 (email identity) is one-way: creators from the phone-number
era keep their keys and records but can never recover their account, and if
they sign up again with an email they get a new creator code. Restoring the
backup is the only way back. For the demo, start from a fresh database.

Run the same command after every upgrade, before restarting the service. Test
each new migration on a copy of the demo database first:
`cp pixelproof.db /tmp/t.db && pxp-admin --db /tmp/t.db migrate`.

## 6. Start the service

```sh
install -m 644 /root/bundle/deploy/pixelproof.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pixelproof
systemctl status pixelproof
journalctl -u pixelproof -n 20      # JSON lines; no Photo IDs, email addresses, codes or tokens
systemd-analyze security pixelproof # exposure score, should be "OK"
curl -s http://127.0.0.1:8000/v1/health   # {"status":"ok"}
```

If the service will not start, check the journal for the self-check message.
Common causes are a secret shorter than 32 bytes, a missing
`ALLOWED_EMAIL_DOMAINS`, `MOCK_MAIL=1` or missing `SMTP_*` with `ENV=production`,
or the schema version not matching (run `migrate`).

## 7. Caddy

```sh
install -m 755 /root/bundle/caddy /usr/bin/caddy
groupadd --system caddy; useradd --system --gid caddy --home /var/lib/caddy --shell /usr/sbin/nologin caddy
install -d -o caddy -g caddy /var/lib/caddy /etc/caddy
install -m 644 /root/bundle/deploy/Caddyfile /etc/caddy/Caddyfile
echo "PXP_HOST=10.0.0.5" > /etc/caddy/caddy.env      # the VM IP or hostname phones use
caddy validate --config /etc/caddy/Caddyfile --envfile /etc/caddy/caddy.env
```

Use Caddy's standard `caddy.service` unit (from the Caddy repository's
`dist/init`) and add `EnvironmentFile=/etc/caddy/caddy.env` to it. Then run
`systemctl enable --now caddy`.

Notes:

* `tls internal` makes Caddy create its own root CA. The leaf certificate gets
  an IP SAN when `PXP_HOST` is an IP. `default_sni` covers phones that connect
  to a bare IP and therefore send no SNI.
* Caddy listens on 443 only (`auto_https disable_redirects`).
* Request bodies on `/v1/*` are capped at 32 KB, and the app also caps them at
  16 KB. Header, body and write timeouts are 10 s.
* Responses carry HSTS and `nosniff`, and have no `Server` header.
* There is no access log, because the site block has no `log` directive.
* `/dev/mail` (only with `MOCK_MAIL=1`) answers only to loopback.

## 8. Export Caddy's root CA for the app

The Android app trusts only the project CA (network security config). Export it
once, after Caddy's first start:

```sh
ROOT=/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt
openssl x509 -in "$ROOT" -noout -subject -fingerprint -sha256
cp "$ROOT" /srv/pixelproof/download/pixelproof-root-ca.crt     # optional, for testers
```

Copy `root.crt` to the build machine and hand it to the app owner. It goes into
the app's network-security config as the only trust anchor for the registry
host. The app owner rebuilds the APK, and should note the SHA-256 fingerprint
above in the release notes. The root lives for about 10 years. The
intermediate and leaf certificates rotate automatically and need no app change.
**Back up `/var/lib/caddy/.local/share/caddy/pki`**: if it is lost, Caddy
creates a new root and every installed APK stops trusting the server.

## 9. Backups and housekeeping (cron)

`/etc/cron.d/pixelproof`:

```cron
# m  h  dom mon dow user        command
15   2  *   *   *   pixelproof  /usr/local/bin/pxp-admin --db /var/lib/pixelproof/pixelproof.db backup --out /var/lib/pixelproof/backups --keep 7
*/10 *  *   *   *   pixelproof  /usr/local/bin/pxp-admin --db /var/lib/pixelproof/pixelproof.db purge >/dev/null
```

* `backup` uses SQLite's online backup API, runs `PRAGMA integrity_check` on the
  copy, sets mode 600 and keeps the newest 7 copies. A non-zero exit means the
  copy failed its check, and cron mails root.
* `purge` deletes nonces older than 10 minutes, OTP challenges and tokens older
  than 24 h, mock email older than 1 h, and audit rows older than 90 days. Records
  and keys are never purged.
* Copy `/var/lib/pixelproof/backups` off the VM regularly.

**Restore rehearsal (do once before the demo):**

```sh
pxp-admin restore /var/lib/pixelproof/backups/pixelproof-<stamp>.db --check
# -> integrity ok, schema 1 (expected 1), creators=…, keys=…, records=…
systemctl stop pixelproof
install -o pixelproof -g pixelproof -m 600 /var/lib/pixelproof/backups/pixelproof-<stamp>.db /var/lib/pixelproof/pixelproof.db
rm -f /var/lib/pixelproof/pixelproof.db-wal /var/lib/pixelproof/pixelproof.db-shm
systemctl start pixelproof && curl -s http://127.0.0.1:8000/v1/health
```

## 10. Smoke test

Run this on the VM with `MOCK_MAIL=1` (before switching to real email). It
completes onboarding, creates a record, then looks it up publicly, all through
Caddy and TLS. The mock email inbox is read directly from uvicorn on loopback.

```sh
/opt/pixelproof/venv/bin/python /root/bundle/scripts/smoke.py \
  --base-url https://10.0.0.5 --cafile /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt \
  --mail-url http://127.0.0.1:8000/dev/mail --random-key --email smoke.test@iiitd.ac.in
# ... "smoke test passed"
```

Then, from a laptop on the LAN:

```sh
curl --cacert root.crt https://10.0.0.5/v1/health              # {"status":"ok"}
curl --cacert root.crt -o /dev/null -w '%{http_code}\n' https://10.0.0.5/dev/mail   # 404
curl --cacert root.crt -sI https://10.0.0.5/v1/time | grep -iE 'strict|server|cache'
```

With real email (section 4b), sign up once from a phone with your own
`@iiitd.ac.in` address: the code should arrive within a minute (check spam), a
`@gmail.com` address must be refused with "Enter your @iiitd.ac.in email
address.", and a fourth code within the hour must be refused.

Use a test address for the smoke test, and run `pxp-admin stats` afterwards. The
smoke creator can be removed later with `DELETE /v1/creators/me`, or left in a
demo database.

## 11. Daily operations

| Task | Command |
| --- | --- |
| Watch demo codes (`MOCK_MAIL=1` only) | `pxp-admin --db … mail-tail -f` |
| Mail delivery problems | `journalctl -u pixelproof -g 'mail delivery failed'` |
| Counts and audit spikes | `pxp-admin --db … stats` |
| Revoke a stolen key | `pxp-admin --db … revoke-key KEY_XXXXXXXXXXXX --reason compromised` |
| Take down a record | `pxp-admin --db … unpublish <photo_id> --reason "abuse report"` |
| Logs | `journalctl -u pixelproof -f` (JSON, redacted) |

## 12. Upgrade

1. Build a new wheel folder (section 1). Copy it to `/opt/pixelproof/wheels.new`.
2. Run `pxp-admin backup` (always, right before `migrate`).
3. Install into a fresh venv (`/opt/pixelproof/venv.new`).
4. Run `pxp-admin migrate` from the new venv.
5. Swap the venv directories, then `systemctl restart pixelproof`.
6. Run the smoke test.

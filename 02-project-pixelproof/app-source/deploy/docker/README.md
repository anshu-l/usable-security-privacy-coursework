# Docker deployment (laptop and the demo VM)

`deploy/docker/pxp.sh` runs the PixelProof registry in containers. It is how the
registry runs on a laptop for testing **and** how it runs in production on the
institute VM. The other way to deploy, a native systemd install, is described in
`deploy/RUNBOOK.md`; both use the same server code, Caddyfile and egress rule.

Run `deploy/docker/pxp.sh` with no arguments for the list of commands.

## What runs where

| Container | What it does | Network | Runs as |
| --- | --- | --- | --- |
| `pxp-registry` | The FastAPI registry on `127.0.0.1:8000` (never reachable from the network directly) | host | uid 10001 |
| `pxp-caddy` | HTTPS on port 443 with its own certificate authority (CA); forwards `/v1/*` to the registry | host | root in the container |
| `pxp-jobs` | Purges old rows every 10 minutes and makes a checked backup once a day (keeps 7) | none | uid 10001 |

All three have a read-only root filesystem, no Linux capabilities (Caddy only
gets the one needed to bind port 443) and `no-new-privileges`.

| Kept on the machine | Where | Why it matters |
| --- | --- | --- |
| Secrets and settings | `deploy/docker/.env` (mode 600, git-ignored) | `EMAIL_PEPPER` must never change: a new one makes every account unrecoverable. Holds the SMTP app password in production. |
| Database and backups | Docker volume `pxp-registry-data` | The registry's data; backups in `backups/` inside it. |
| Caddy's CA | Docker volumes `pxp-caddy-data`, `pxp-caddy-config` | Every APK trusts exactly this CA. Lose it and every installed APK stops working. |
| Public CA certificate | `deploy/docker/out/root.crt` (git-ignored) | Copied out by `pxp.sh up`/`ca`; the APK build needs it. |

**Never run `pxp.sh reset` on the production VM.** It deletes the database, the
backups and the CA.

## Production: the demo VM

| | |
| --- | --- |
| VM | `course-vm`, `VM_IP`, Ubuntu 24.04, 6 CPUs, 5.8 GB RAM |
| Reached by | The institute VPN only (FortiClient). Laptops and phones must be on the VPN. |
| Code | `~/pixelproof` (copied with `git archive`, see below; no GitHub credentials on the VM) |
| Mode | `ENV=production`, real email through a dedicated Gmail account and app password |
| Verified | 2026-11-16: two phones signed up at the same time over the VPN, codes arrived by email, protect and check worked |

Things that are specific to this network:

- **Everyone on the VPN looks like one address.** The VPN gateway rewrites
  (NATs) all users to `192.168.1.99`, so the per-IP rate limits are shared by all
  demo users. With `RATE_LIMIT_PROFILE=demo` (the default here) that is about 25
  sign-ups and 50 code requests per hour, and 300 photo checks per minute, in
  total. Raise the limits before a larger session.
- **ufw is installed but inactive** (`sudo ufw status` says `inactive`), so port
  443 is reachable from the institute network and the VPN without any firewall
  change. We deliberately did **not** switch ufw on: enabling a firewall over
  SSH is the one step that can lock you out. Do it only with a fallback console
  (for example the VMware console), allowing SSH first.
- **Outbound traffic of the registry is limited** by the egress rule (below): it
  can answer Caddy, ask the local DNS resolver and send email on port 587;
  everything else it tries is refused.

### First-time setup on a VM

Every `sudo` command is typed by the VM's owner. Keep your SSH session open while
you work, and never change ufw's state or the SSH configuration.

1. **Update and reboot** (applies security updates, clears "restart required"):
   `sudo apt update && sudo apt upgrade -y`, then `sudo reboot` and reconnect.
2. **Install Docker** from Ubuntu's own package: `sudo apt install -y docker.io`.
   Then `sudo usermod -aG docker $USER` and `newgrp docker` (or log in again).
   Membership of the `docker` group is equivalent to root; fine on your own VM.
   Check with `docker info --format '{{.ServerVersion}}'` and `ip -4 route`
   (your default route must be unchanged; Docker adds `172.17.0.0/16`).
3. **Copy the code** from your laptop (on the VPN), exactly what is committed on
   `main`; `.env` and `out/` are not included because git ignores them:

   ```bash
   git archive main | ssh user@VM_IP 'mkdir -p ~/pixelproof && tar -x -C ~/pixelproof'
   ```
4. **Start it** on the VM: `cd ~/pixelproof && deploy/docker/pxp.sh up VM_IP`.
   This creates the VM's own secrets, builds the image from the hash-pinned
   lock, creates and migrates a fresh database, starts the three containers with
   a new CA, and ends with `registry up: ... {"status":"ok"}`.
5. **Switch to real email**: `deploy/docker/pxp.sh smtp` asks for the sending
   Gmail address and its app password (hidden prompt) and sets `ENV=production`.
   Use a separate app password per machine so each can be revoked alone. Then run
   `deploy/docker/pxp.sh up VM_IP` again, and check the login without
   sending anything:

   ```bash
   docker exec pxp-registry python -c "import os,ssl; from app.core.otp import _SMTPv4; s=_SMTPv4(os.environ['SMTP_HOST'],587,timeout=10); s.ehlo(); s.starttls(context=ssl.create_default_context()); s.ehlo(); s.login(os.environ['SMTP_USER'],os.environ['SMTP_PASSWORD']); print('SMTP login OK, no mail sent'); s.quit()"
   ```
6. **Install the egress rule** (only affects uid 10001, the registry; SSH and
   everything else are untouched). The rule file names the user `pixelproof`,
   which only exists inside the container, so it is rewritten to uid 10001:

   ```bash
   sudo install -d -m 755 /etc/pixelproof
   sed 's/meta skuid "pixelproof"/meta skuid 10001/' deploy/pixelproof-egress.nft | sudo tee /etc/pixelproof/egress.nft >/dev/null
   sudo install -m 644 deploy/pixelproof-egress.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now pixelproof-egress
   sudo nft list table inet pxp_egress
   ```

   Verify: the SMTP check above still prints OK, and this one is refused:
   `docker exec pxp-registry python -c "import socket; socket.create_connection(('1.1.1.1', 443), 5)"`
   (`ConnectionRefusedError`). Undo with `sudo systemctl disable --now pixelproof-egress`.

### Build and hand out the APK for the VM (on the laptop)

The APK has the server address and the server's CA built in, so the VM needs its
own APK.

1. Copy the VM's CA (a public certificate, not a secret) and compare its
   fingerprint with the one `pxp.sh up` printed on the VM:

   ```bash
   scp user@VM_IP:pixelproof/deploy/docker/out/root.crt deploy/docker/out/vm-root.crt
   openssl x509 -in deploy/docker/out/vm-root.crt -noout -fingerprint -sha256
   curl --cacert deploy/docker/out/vm-root.crt https://VM_IP/v1/health
   ```
2. Build (about 10 minutes, capped at 8 GB / 3 cores):

   ```bash
   APK_CA=deploy/docker/out/vm-root.crt deploy/docker/pxp.sh apk VM_IP
   ```

   It prints the fingerprint it bakes in first; press Ctrl+C if it is not the
   VM's. The result is `deploy/docker/out/apk/pixelproof-preview-VM_IP.apk`.
3. Users connect their phone to the VPN, uninstall any older PixelProof, install
   this APK, and sign up with their `@iiitd.ac.in` address.

### Operating it (on the VM, in `~/pixelproof`)

| Task | Command |
| --- | --- |
| Follow the registry log | `deploy/docker/pxp.sh logs` |
| Mail problems | `docker logs pxp-registry 2>&1 \| grep "mail delivery failed"` (`auth` = wrong app password, `connection` = port 587 blocked, `rejected by the server (SMTP 550)` = Gmail quota) |
| Counts and audit events | `deploy/docker/pxp.sh admin stats` |
| Backup/purge log | `deploy/docker/pxp.sh jobs` |
| Copy backups off the VM | `deploy/docker/pxp.sh backups` on the VM, then `scp -r user@VM_IP:pixelproof/deploy/docker/out/backups ./vm-backups` on the laptop |
| Replace the app password | Revoke it in the Google account, create a new one, `pxp.sh smtp`, `pxp.sh up VM_IP` |
| Stop / start | `deploy/docker/pxp.sh down` / `deploy/docker/pxp.sh up VM_IP` (data, CA and `.env` are kept) |

Gmail allows about 500 emails a day per account. A laptop stack that also sends
real email from the same account shares that quota; stop it with `pxp.sh down`
when it is not needed.

### Updating the VM to a newer `main`

1. Take a backup first, because `pxp.sh up` runs database migrations and
   migrations can be one-way: `deploy/docker/pxp.sh admin backup` on the VM
   (`pxp.sh up` does not do this by itself yet).
2. Copy the new code (step 3 above). The VM's `.env`, database, backups and CA are
   not touched by the copy.
3. `deploy/docker/pxp.sh up VM_IP`, then the health and SMTP checks.
4. If the server address or CA did not change, installed APKs keep working; app
   changes need a new APK (build steps above).

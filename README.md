# Bazook — OpenCode on AWS Lightsail

Persistent OpenCode server infrastructure on a single Lightsail instance,
managed with AWS CDK.

The stack provides the Lightsail instance, static IP, daily auto-snapshot,
explicit firewall rules, a private retained Lightsail bucket, first-boot
secrets bootstrap, the native OpenCode runtime under systemd with a persistent
workspace, baseline toolchain, managed service configuration, authenticated
health checks, an update script, Caddy HTTPS with automatic Let's Encrypt
certificates, explicit DNS management (manual or optional Route 53 A record),
and nightly SQLite-consistent state backups with configurable bucket retention.

## Architecture

```text
CDK stack (account 611411462849, eu-west-2)
├── Lightsail Instance (Ubuntu 24.04, medium_3_0)
│   ├── static IP attached
│   ├── inbound TCP 22, 80, 443 from IPv4 and IPv6
│   ├── daily AutoSnapshot at 03:00 UTC
│   └── user data: POSIX-sh wrapper -> bash bootstrap
│       ├── 2G /swapfile enabled and persisted in /etc/fstab
│       ├── baseline toolchain, Node 24, pnpm 11.24.0
│       ├── Caddy from the official package repository (HTTPS + Let's Encrypt)
│       ├── OpenCode installed as ubuntu at pinned version (curl installer)
│       ├── Workspace /home/ubuntu/workspace owned by ubuntu
│       ├── systemd units: opencode-secrets.service, opencode.service, caddy.service
│       ├── nightly backup job: SQLite .backup + non-secret config -> bucket backups/
│       └── cron: /etc/cron.d/opencode-backup at 04:30 UTC
├── Lightsail Bucket (small_1_0, private, retained, accessible only to the instance)
├── Route 53 A record (optional; only when dnsMode=route53)
└── outputs: PublicIp, Hostname, InstanceName, OpenCodeUrl, BucketName, SshCommand
```

The instance reaches its private bucket through Lightsail's instance-to-bucket
access; no AWS access keys are stored in the CDK app, template, or user data.
On first boot the bootstrap installs the AWS CLI and starts a oneshot systemd
unit that downloads `secrets.env` from the bucket, or generates an
`OPENCODE_PASSWORD` and uploads it only when the object does not exist. The
OpenCode managed service is then configured as `ubuntu` on
`127.0.0.1:49374` using that fetched password and started by systemd. Caddy
listens publicly on TCP 80/443, obtains and renews Let's Encrypt certificates
for `hostname`, redirects HTTP to HTTPS, and reverse-proxies WebSocket/SSE
traffic to the loopback OpenCode server. Caddy adds no authentication; OpenCode
owns web auth and pairing.

Deployment identity shared by the CDK stack, user-data tokens, and shell assets
lives in `lib/deployment/constants.ts` (OpenCode port, `ubuntu` user/home, and
OpenCode/`/opt/opencode` paths). Context validation lives under `lib/config/`,
stack resource builders under `lib/stack/`, and user-data rendering under
`lib/user-data/`. `assets/opencode-common.sh` is the single source for shared
shell helpers: it is inlined into `bootstrap.sh` and installed for `update.sh`
to source.

## Prerequisites

- Node.js 24 and pnpm 11
- AWS CLI v2 with credentials for the target account
- CDK bootstrapped in the production account and region:
  `pnpm cdk bootstrap aws://611411462849/eu-west-2`
- The regional Lightsail default key pair for SSH (download it once from the
  Lightsail console if needed)
- A DNS zone you control for `hostname` (any provider in manual mode, or a
  Route 53 hosted zone ID if you use `dnsMode=route53`)

## Deploy

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm lint
pnpm synth
pnpm deploy --profile <your-profile>
```

Every setting has a default in `lib/config/`. Override any current key with
`-c key=value`:

| Key                | Default                              | Purpose                                             |
| ------------------ | ------------------------------------ | --------------------------------------------------- |
| `hostname`         | `opencode.akronrealty.co`            | Public FQDN without scheme                         |
| `instanceName`     | `bazook`                             | Lightsail resource name prefix                      |
| `bundleId`         | `medium_3_0`                         | Instance size; changing it replaces the instance    |
| `blueprintId`      | `ubuntu_24_04`                       | OS image; changing it replaces the instance         |
| `availabilityZone` | `eu-west-2a`                         | Availability zone in `eu-west-2`                    |
| `opencodeVersion`  | `2.6.4`                              | Pinned OpenCode version installed at first boot     |
| `dnsMode`          | `manual`                             | `manual` (no DNS resources) or `route53` (create A record) |
| `tlsMode`          | `auto`                               | `auto` (Caddy automatic HTTPS for `hostname`) or `http` (no-domain/IP-only plain HTTP on port 80) |
| `hostedZoneId`    | none                                 | Required when `dnsMode=route53`; Route 53 hosted zone ID |
| `recordName`      | `<hostname>`                         | Optional Route 53 record FQDN; validated in all modes, used only in `route53` mode |
| `bucketName`       | `<instanceName>-<account>`           | Optional override; 3-63 lowercase letters/numbers/hyphens |
| `backupRetentionDays` | `30`                              | Days to keep local and bucket backups; positive integer 1-3650 |

The default bucket name is deterministic, for example
`bazook-611411462849`. The deploy prints six outputs: `PublicIp`,
`BucketName`, `Hostname`, `InstanceName`, `OpenCodeUrl`, and `SshCommand`.
`OpenCodeUrl` is `https://<hostname>` and is served by Caddy once DNS points
the hostname at the static IP. With `-c tlsMode=http`, Caddy serves plain HTTP
on port 80 with no TLS, and the stack outputs `OpenCodeUrl = http://<PublicIp>`.

> **Temporary no-domain/IP-only use:** `tlsMode=http` is for no-domain/IP-only
> deployments (plain HTTP, no TLS; use only for testing/trusted networks). It
> disables Caddy's automatic Let's Encrypt/hostname TLS; deploy with
> `pnpm deploy --profile <your-profile> -c tlsMode=http`.

Deploy with no domain over plain HTTP (temporary/testing or trusted networks):

```bash
pnpm deploy --profile <your-profile> -c tlsMode=http
```

Deploy with manual DNS (the default; creates no Route 53 resources):

```bash
pnpm deploy --profile <your-profile>
```

Deploy with Route 53 managing the A record in an existing hosted zone:

```bash
pnpm deploy --profile <your-profile> \
  -c dnsMode=route53 -c hostedZoneId=Z1234567890ABC
```

Optionally override the record name (a bare FQDN, defaulting to `hostname`):

```bash
pnpm deploy --profile <your-profile> \
  -c dnsMode=route53 -c hostedZoneId=Z1234567890ABC \
  -c hostname=opencode.example.com -c recordName=opencode.example.com
```

`hostedZoneId` is required and validated in Route 53 mode; a missing or
malformed value fails synthesis. In manual mode, supplied `hostedZoneId` and
`recordName` values are still validated but create no DNS resources and are
ignored. The Route 53 record points the record name at the stack's static IP.

## HTTPS and DNS

In the default `tlsMode=auto`, Caddy's site address is the configured `hostname`. Caddy listens publicly on
TCP 80 and 443, handles HTTP-to-HTTPS redirects automatically, obtains and
renews Let's Encrypt certificates via HTTP-01, and proxies requests including
WebSocket and SSE streams to `127.0.0.1:49374`. OpenCode stays on loopback, and
Caddy does not add an authentication layer. The stack opens inbound TCP 22, 80,
and 443 for IPv4 and IPv6, but public HTTPS also requires a DNS record for
`hostname` pointing at the `PublicIp` output.

### Plain HTTP / no-domain mode (`tlsMode=http`)

Set `-c tlsMode=http` for a no-domain/IP-only temporary deployment. Caddy then
serves plain HTTP on port 80 (`:80` catch-all) and proxies to
`127.0.0.1:49374`; it does not try to obtain certificates or use `hostname`.
There is no TLS, so use this only for testing or trusted networks. The stack
outputs `OpenCodeUrl = http://<PublicIp>` (`http://<static-ip>`).

### Manual DNS mode (default)

No DNS resources are created. Create an `A` record at any DNS provider:

- Name: your configured `hostname`, for example `opencode.akronrealty.co`
- Type: `A`
- Value: the stack's `PublicIp` output (the Lightsail static IP)
- TTL: provider default or 300 seconds

For Cloudflare, set the record to **DNS only** (grey cloud), not proxied
(orange cloud), so Let's Encrypt HTTP-01 validation can reach Caddy on port 80.
Caddy retries certificate issuance until DNS resolves to the static IP.

### Route 53 mode

With `-c dnsMode=route53 -c hostedZoneId=Z...`, CDK creates one `A` record in
the supplied hosted zone with name `recordName` (default `hostname`), TTL 300,
and value equal to the static IP. The hosted zone itself is not managed; only
the record is. The record name is emitted as a fully qualified name without
duplicating the zone suffix.

### Verify HTTPS and Caddy

After deployment and DNS propagation, check DNS, TLS, and Caddy:

```bash
dig +short <Hostname>
curl -I http://<Hostname>
curl -I https://<Hostname>
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
sudo systemctl status caddy --no-pager
sudo journalctl -u caddy -b --no-pager
```

`curl -I http://<Hostname>` should redirect to HTTPS and `curl -I
https://<Hostname>` should return a valid certificate response. Live acceptance
of HTTPS, web login, pairing, and TUI connections requires a deployed Lightsail
instance and DNS record pointing at it; local `pnpm test` and `pnpm synth` only
verify configuration and synthesized templates.

## First boot and secrets

Lightsail prepends its own `#!/bin/sh` script to user data, so the rendered
user data is a POSIX-sh wrapper. It writes the bash bootstrap to
`/usr/local/sbin/opencode-bootstrap.sh` and executes it with `/bin/bash`.

During first boot the bootstrap:

1. Logs to `/var/log/opencode-bootstrap.log` (also visible through the
   instance console output).
2. Configures a persistent 2G `/swapfile` (with a `dd` fallback when
   `fallocate` is unavailable) and enables it via `swapon` and `/etc/fstab`.
3. Installs `ca-certificates`, `curl`, `unzip`, `openssl`, then installs the
   baseline toolchain: `git`, `build-essential`, `python3`, `jq`, `ripgrep`,
   `libstdc++6`, and `libgcc-s1`. It also installs `sqlite3` and `cron` for
   nightly backups. `tmux` is not installed.
4. Installs Caddy from the official Caddy package repository (Cloudsmith GPG
   key and apt source then `apt-get install caddy`) and keeps the package from
   running its default site until the configured Caddyfile is in place.
5. Installs AWS CLI v2 from the official installer if `aws` is missing.
6. Installs Node.js 24 (NodeSource) and pnpm 11.24.0 globally.
7. Creates `/opt/opencode`, `/opt/opencode/bin`, the root-owned backup
   directory `/opt/opencode/backups` (mode `0700`), the root-owned
   `/var/log/opencode-backup.log` (mode `0640`), and the persistent Workspace
   `/home/ubuntu/workspace` owned by `ubuntu:ubuntu`. No repositories or GitHub
   credentials are preconfigured.
8. Installs OpenCode from the official installer
   (`https://opencode.ai/v2/install`) as `ubuntu`, pinned with
   `--version <opencodeVersion> --no-modify-path`, producing
   `/home/ubuntu/.opencode/bin/opencode`. It verifies the installed version and
   adds `~/.opencode/bin` to the `ubuntu` user's `.profile` and `.bashrc`.
9. Writes `/opt/opencode/bin/opencode-common.sh` (mode `0644`),
   `/opt/opencode/bin/fetch-secrets.sh` (mode `0750`),
   `/opt/opencode/bin/update.sh` (mode `0750`),
   `/opt/opencode/bin/backup-sync.sh` (mode `0750`),
   `/etc/systemd/system/opencode-secrets.service`,
   `/etc/systemd/system/opencode.service`, and `/etc/caddy/Caddyfile`
   (mode `0644`), plus `/etc/cron.d/opencode-backup` (mode `0644`).
10. Validates the Caddyfile with
    `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`, then
    reloads systemd, enables the OpenCode units, and starts
    `opencode-secrets.service`.
11. Reads `OPENCODE_PASSWORD` from `/opt/opencode/secrets.env` and initializes
    the managed service configuration as `ubuntu`:
    `opencode service set hostname 127.0.0.1`,
    `opencode service set port 49374`, and
    `opencode service set password <fetched password>`. The password is never
    logged.
12. Starts (or restarts) `opencode.service` and polls the authenticated
    `http://127.0.0.1:49374/api/info` endpoint with Basic auth
    `opencode:<password>` until healthy. It logs the unit status and recent
    journal lines and fails bootstrap if health never passes.
13. After OpenCode is healthy, enables `caddy.service` and starts or reloads
    it. Caddy binds public TCP 80/443 for `hostname`; OpenCode remains bound to
    `127.0.0.1:49374`.
14. Enables and restarts `cron.service` so `/etc/cron.d/opencode-backup`
    is loaded for the nightly backup schedule.

`opencode-secrets.service` is a `Type=oneshot`, `RemainAfterExit=yes` unit
ordered after `network-online.target`. It runs `fetch-secrets.sh`, which:

- Retries `aws s3api head-bucket` for up to 10 minutes (40 attempts, 15 seconds
  apart) while the Lightsail bucket becomes reachable.
- Downloads `s3://<BucketName>/secrets.env` to `/opt/opencode/secrets.env`
  when the object already exists. This is how reboots and replacement
  instances reuse the same `OPENCODE_PASSWORD`.
- If the object is absent (404), generates
  `OPENCODE_PASSWORD=$(openssl rand -hex 32)`, writes
  `/opt/opencode/secrets.env`, and uploads it to the bucket. It never overwrites
  an existing bucket object.
- Fails on any error other than a missing object and enforces mode `0600` on
  the local secrets file.

No secret values are embedded in CDK context, the CloudFormation template, or
user data. The password is generated on the instance and stored only in the
bucket and local secrets file.

## Runtime

- **OpenCode binary**: `/home/ubuntu/.opencode/bin/opencode`, installed as
  `ubuntu` from the official curl installer at the `opencodeVersion` context
  value. Keeping the curl layout means `opencode upgrade` detects the curl
  install method later.
- **Managed service configuration**: `/home/ubuntu/.config/opencode/service.json`
  (mode `0600`, owned by `ubuntu`). It is initialized on first boot with
  hostname `127.0.0.1`, port `49374`, and the password from
  `OPENCODE_PASSWORD`. The service registers itself under
  `/home/ubuntu/.local/state/opencode/service.json`, which is how
  `opencode pair` discovers it while `opencode.service` is running.
- **Systemd supervision**: `opencode.service` runs
  `/home/ubuntu/.opencode/bin/opencode serve --service` in the foreground as
  `ubuntu` with `HOME=/home/ubuntu`, XDG directories under the home directory,
  `WorkingDirectory=/home/ubuntu/workspace`, `Restart=always`, and
  `RestartSec=5`. It has `Requires=opencode-secrets.service` and is ordered
  `After=network-online.target opencode-secrets.service`. The service
  environment loads provider credentials from
  `EnvironmentFile=/opt/opencode/secrets.env`; provider keys are never stored
  in CDK context, the template, or user data. Add provider keys either to that
  root-owned file (then restart the unit) or through OpenCode's own
  authentication.
- **Caddy**: `/etc/caddy/Caddyfile` uses the configured `hostname` as the
  site address, which enables Caddy automatic HTTPS (Let's Encrypt) and
  HTTP-to-HTTPS redirects on public TCP 80/443. It reverse-proxies to
  `127.0.0.1:49374` with `flush_interval -1` for WebSocket/SSE streaming.
  There is no auth layer in Caddy.
- **Logs**: bootstrap logs to `/var/log/opencode-bootstrap.log`; the systemd
  units log to journald (`journalctl -u opencode.service`,
  `journalctl -u opencode-secrets.service`, and `journalctl -u caddy`), with
  `SyslogIdentifier=opencode` for the server.
- **Lifecycle caveat**: systemd supervises the managed service. Use
  `systemctl` for start/stop/restart. OpenCode's `service get/set/status`
  commands read/write the same managed-service configuration and registration;
  `service set` stops the running background process it finds. Prefer stopping
  `opencode.service` first when deliberately changing service config, then
  start it again. OpenCode's managed-service mode is an internal contract:
  verify commands and behavior after upgrades.

### Verify health

```bash
sudo bash -c 'set -a; . /opt/opencode/secrets.env; set +a; curl -fsS -u "opencode:${OPENCODE_PASSWORD}" http://127.0.0.1:49374/api/info'
```

A healthy server returns HTTP 200 with JSON server info. Unauthenticated
requests are rejected.

### Pairing links from browser SSH

SSH to the instance as `ubuntu` and run `opencode pair` against the configured
public URL:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
opencode pair --url https://<Hostname>
```

`opencode pair` uses the running managed service registration to mint a
one-time link/QR code pointing at `https://<Hostname>`. Links are single-use
and expire after a few minutes (about 5 minutes); open the link or scan the QR
in the browser to receive a signed-in session. Paired sessions persist across
reconnects until you change the server password, which revokes all paired
sessions. Public HTTPS at `https://<Hostname>` is served by Caddy once DNS
points at the static IP. You can also sign in to the web UI directly with the
password from `/opt/opencode/secrets.env` on the server.

### Web login

Open `https://<Hostname>` in a browser and sign in with the server password
`OPENCODE_PASSWORD` from `sudo cat /opt/opencode/secrets.env` on the instance.
No pairing is required for password login.

### TUI

Connect a local TUI directly to the public HTTPS endpoint using the server
password:

```bash
OPENCODE_PASSWORD='<password>' opencode --server https://<Hostname>
```

No pairing is needed for TUI. Sessions, tools, and shell commands run on the
Instance. A local/remote version mismatch warns rather than forcibly
disconnecting.

If public HTTPS is unavailable, forward the loopback OpenCode port over SSH and
use `--server http://127.0.0.1:49374` as a fallback:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem -L 49374:127.0.0.1:49374 ubuntu@<PublicIp>
OPENCODE_PASSWORD='<password>' opencode --server http://127.0.0.1:49374
```

## Status, logs, and secrets

Inspect the synthesized stack and its diff locally:

```bash
pnpm synth
pnpm diff --profile <your-profile>
```

Check the instance state and static IP:

```bash
aws lightsail get-instance --instance-name <InstanceName> --region eu-west-2
aws lightsail get-static-ip --static-ip-name <InstanceName>-ip --region eu-west-2
```

Connect using the `SshCommand` output:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
```

On the instance, inspect bootstrap, services, and logs:

```bash
sudo tail -n 200 /var/log/opencode-bootstrap.log
sudo systemctl status opencode-secrets.service opencode.service --no-pager
sudo journalctl -u opencode-secrets.service -b --no-pager
sudo journalctl -u opencode.service -b --no-pager
sudo journalctl -u opencode.service -f
sudo systemctl status caddy --no-pager
sudo journalctl -u caddy -b --no-pager
ls -l /opt/opencode/secrets.env /home/ubuntu/.config/opencode/service.json
```

`/opt/opencode/secrets.env` is mode `0600` and contains
`OPENCODE_PASSWORD`. Treat it and the bucket object as secrets:

```bash
sudo cat /opt/opencode/secrets.env
aws s3 ls s3://<BucketName>/ --region eu-west-2
aws s3 cp s3://<BucketName>/secrets.env - --region eu-west-2
```

## Backups

Two independent recovery layers exist:

1. Lightsail AutoSnapshot of the whole instance daily at 03:00 UTC (Lightsail
   default seven-day snapshot window).
2. Nightly OpenCode state backup at 04:30 UTC, after the AutoSnapshot, run as
   root by `/etc/cron.d/opencode-backup`.

The backup script `/opt/opencode/bin/backup-sync.sh`:

- Creates `/opt/opencode/backups/opencode-db-<UTC stamp>.db` using
  `sqlite3 <db> ".backup ..."` for an online, SQLite-consistent copy. It
  writes to a temporary file, enforces mode `0600`, and renames into place;
  temporary files are removed on error. A missing OpenCode database fails
  non-zero with a clear log entry.
- Archives only non-secret config files from `/home/ubuntu/.config/opencode`
  (`opencode.json`, `opencode.jsonc`, `config.json` when present) to
  `/opt/opencode/backups/opencode-config-<UTC stamp>.tar.gz`. It explicitly
  excludes `service.json` and `cli.json`, and skips the archive cleanly when
  no config files exist.
- Syncs `opencode-db-*.db` and `opencode-config-*.tar.gz` to
  `s3://<BucketName>/backups/` in `eu-west-2` using the instance's bucket
  access. The local backup directory is root-owned mode `0700`.
- Prunes local artifacts older than `backupRetentionDays` and bucket objects
  under `backups/` older than the same cutoff using
  `aws s3api list-objects-v2` plus `jq`. Only recognized backup artifact
  names are pruned; other objects are never deleted.
- Logs every action to `/var/log/opencode-backup.log` and exits non-zero on
  SQLite, archive, list, prune, or sync failures.

Run the job or a no-mutation dry run manually:

```bash
sudo /opt/opencode/bin/backup-sync.sh
sudo DRY_RUN=1 /opt/opencode/bin/backup-sync.sh
sudo DRY_RUN=1 RETENTION_DAYS=7 /opt/opencode/bin/backup-sync.sh
```

`DRY_RUN=1` creates no local artifacts or directories, calls
`aws s3 sync --dryrun`, and logs what would be created, synced, or deleted
without deleting locally or in the bucket. `RETENTION_DAYS` overrides the
configured `backupRetentionDays` for one run. The configured value is baked
into the rendered script on first boot; changing context requires replacing the
instance (or using the environment override for one run).

Backup inventory and secret handling:

- `s3://<BucketName>/secrets.env`: generated server password, retained across
  instance replacement; not part of the database/config backups.
- `opencode-db-<UTC stamp>.db`: full OpenCode SQLite state. It contains
  sessions and **provider credentials/OAuth tokens** configured through
  OpenCode, so treat every database backup as a secret.
- `opencode-config-<UTC stamp>.tar.gz`: non-secret configuration files only;
  secrets such as `service.json` and `cli.json` are excluded.
- The Lightsail bucket is private, accessible only to the instance, and
  retained when the stack is destroyed. Anyone with bucket or instance access
  can read the password, database, and provider credentials.

## Restore

### Whole-instance restore from a Lightsail snapshot

Use this after disk corruption or a failed instance. Data written after the
snapshot time is lost.

1. In the Lightsail console, choose Snapshots, select an automatic snapshot of
   the instance, and create a new instance from it in `eu-west-2`.
2. Detach the static IP from the old/failed instance if it is still attached,
   then attach `<InstanceName>-ip` (the stack's static IP) to the new
   instance. The public address and DNS record stay unchanged.
3. SSH in with the `SshCommand` key and verify the stack:

```bash
sudo systemctl status opencode-secrets.service opencode.service caddy --no-pager
sudo tail -n 100 /var/log/opencode-bootstrap.log
sudo bash -c 'set -a; . /opt/opencode/secrets.env; set +a; curl -fsS -u "opencode:${OPENCODE_PASSWORD}" http://127.0.0.1:49374/api/info'
```

The snapshot retains local backups, secrets, config, and the workspace as of the
snapshot time.

### State-only restore from bucket backups

Use this to restore OpenCode sessions/configuration into a fresh instance while
reusing the retained bucket secrets. The bucket keeps `secrets.env`, so the
fresh instance boots with the same password, and bootstrap recreates the
managed service configuration.

1. Boot a fresh instance with the same retained bucket (for example replace the
   instance through CDK by changing `bundleId` or `blueprintId`, keeping the
   stack and bucket). Wait for bootstrap to finish and for OpenCode to be
   healthy.
2. SSH in, stop OpenCode, and list available backups:

```bash
sudo systemctl stop opencode.service
aws s3 ls s3://<BucketName>/backups/ --region eu-west-2
```

3. Copy and install the chosen database backup, preserving ownership for
   `ubuntu`:

```bash
sudo aws s3 cp s3://<BucketName>/backups/opencode-db-<STAMP>.db /tmp/opencode-restore.db --region eu-west-2
sudo chown ubuntu:ubuntu /tmp/opencode-restore.db
sudo chmod 0600 /tmp/opencode-restore.db
sudo install -d -m 0700 -o ubuntu -g ubuntu /home/ubuntu/.local/share/opencode
sudo mv /home/ubuntu/.local/share/opencode/opencode.db /home/ubuntu/.local/share/opencode/opencode.db.pre-restore 2>/dev/null || true
sudo install -m 0600 -o ubuntu -g ubuntu /tmp/opencode-restore.db /home/ubuntu/.local/share/opencode/opencode.db
sudo rm -f /home/ubuntu/.local/share/opencode/opencode.db-wal /home/ubuntu/.local/share/opencode/opencode.db-shm
```

4. If a config archive is present, extract only the non-secret config files
   (leave the fresh `service.json` from bootstrap untouched):

```bash
sudo aws s3 cp s3://<BucketName>/backups/opencode-config-<STAMP>.tar.gz /tmp/opencode-config.tar.gz --region eu-west-2
sudo tar -tzf /tmp/opencode-config.tar.gz
sudo install -d -m 0700 -o ubuntu -g ubuntu /home/ubuntu/.config/opencode
sudo tar -xzf /tmp/opencode-config.tar.gz -C /home/ubuntu/.config/opencode
sudo chown -R ubuntu:ubuntu /home/ubuntu/.config/opencode
```

5. Clean up temporary files, restart OpenCode, and verify health:

```bash
sudo rm -f /tmp/opencode-restore.db /tmp/opencode-config.tar.gz
sudo systemctl start opencode.service
sudo systemctl status opencode.service --no-pager
sudo bash -c 'set -a; . /opt/opencode/secrets.env; set +a; for i in $(seq 1 60); do if curl -fsS -u "opencode:${OPENCODE_PASSWORD}" http://127.0.0.1:49374/api/info; then exit 0; fi; sleep 2; done; exit 1'
```

If the health check fails, inspect
`sudo journalctl -u opencode.service -n 100 --no-pager`. Provider credentials
stored inside the restored database may still require re-authentication if they
were revoked downstream.

## Updating OpenCode

Run the on-instance update script as root (a target version argument is
optional; without it, `opencode upgrade` installs the latest release):

```bash
sudo /opt/opencode/bin/update.sh
sudo /opt/opencode/bin/update.sh 2.6.4
```

The script sources the installed shared helper
`/opt/opencode/bin/opencode-common.sh`, checks root, reads
`OPENCODE_PASSWORD` from `/opt/opencode/secrets.env`, verifies the
curl-layout binary at `/home/ubuntu/.opencode/bin/opencode`, and runs
`opencode upgrade` as `ubuntu` with the correct `HOME` and `PATH` so the
curl install method is detected. It verifies the resulting version, restarts `opencode.service`,
polls the authenticated `/api/info` endpoint with a timeout, and exits
non-zero with unit status and journal hints on failure.

Manual update over browser SSH (run these in the `ubuntu` SSH session):

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
opencode upgrade              # or: opencode upgrade 2.6.4
sudo systemctl restart opencode.service
sudo systemctl status opencode.service --no-pager
sudo journalctl -u opencode.service -n 100 --no-pager
```

Then run the authenticated health check above. Changing `opencodeVersion` in
CDK context changes only the first-boot user data of a replacement instance;
use this update script or the manual steps for an existing instance.

### Changing the server password

Rotating the password revokes every paired session because session tokens are
signed with a key derived from the server password. Do it deliberately. Stop
the unit first, update OpenCode's managed service config, update the local and
bucket secrets so bootstrap and health checks stay in sync, then start the
unit and run the health check with the new password:

```bash
sudo systemctl stop opencode.service
opencode service set password '<new-password>'
sudo sed -i "s/^OPENCODE_PASSWORD=.*/OPENCODE_PASSWORD=<new-password>/" /opt/opencode/secrets.env
sudo chown root:root /opt/opencode/secrets.env
sudo chmod 0600 /opt/opencode/secrets.env
sudo aws s3 cp /opt/opencode/secrets.env s3://<BucketName>/secrets.env --region eu-west-2
sudo systemctl start opencode.service
sudo systemctl status opencode.service --no-pager
```

`opencode service set password` writes
`/home/ubuntu/.config/opencode/service.json`, which is the password the
managed service uses. `/opt/opencode/secrets.env` and the bucket copy are used
by bootstrap, health checks, and the update script, so update all three
deliberately; preserve any provider keys in `secrets.env` when editing it
(the `sed` expression assumes a single `OPENCODE_PASSWORD` line and a
password without `/` or `&`, for example `openssl rand -hex 32`).

## Teardown, bucket retention, and redeploy

```bash
pnpm destroy --profile <your-profile>
```

Destroying the stack removes the instance and static IP. The bucket is created
with `DeletionPolicy: Retain` and is intentionally kept because it holds the
server password, database backups, and config archives. Auto snapshots belong
to the instance and are removed with it.

Delete the retained bucket deliberately only when you are sure its secrets and
future backups are no longer needed:

```bash
aws s3 rm s3://<BucketName> --recursive --region eu-west-2
aws lightsail delete-bucket --bucket-name <BucketName> --force-delete --region eu-west-2
```

A redeploy with the same configuration fails while the old bucket name still
exists, because Lightsail bucket names are globally unique and the retained
bucket is no longer part of the stack. Either delete the old bucket first, or
deploy with a different name:

```bash
pnpm deploy --profile <your-profile> -c bucketName=<another-bucket-name>
```

Deleting the bucket and deploying again creates a new bucket and a new first
boot generates a fresh password. Replacing the instance while the stack and its
bucket still exist reuses the existing `secrets.env`.

## Cost levers

- **Instance bundle (`bundleId`)**: defaults to `medium_3_0`. A smaller
  Lightsail bundle lowers the monthly price if builds fit; a larger bundle adds
  memory/CPU. Changing `bundleId` or `blueprintId` replaces the instance.
- **Bucket size and retention**: the bucket uses Lightsail `small_1_0`.
  Keep `backupRetentionDays` modest (default 30) to cap the number and size of
  database/config artifacts retained locally and in the bucket. Workspace git
  repositories are not backed up here; their canonical backup is upstream git.
- **DNS mode**: `manual` creates no DNS resources in the stack; `route53`
  creates one A record in an existing hosted zone (standard Route 53 query/hosted
  zone charges apply if you are not already paying for that zone).
- **Snapshots and static IP**: automatic daily snapshots use Lightsail's
  default seven-day window; extra manual snapshots or additional instances add
  cost. The static IP has no extra charge while attached to a running instance;
  release it if you delete the instance and do not plan to restore.

## Layout

```text
bin/app.ts                          CDK app entry
lib/config/environment.ts           project, environment, account, region, domain
lib/config/schema.ts                context keys, defaults, validation, resolved types
lib/config/load-config.ts           context loading boundary
lib/deployment/constants.ts         shared deployment identity: port, ubuntu user/home, paths
lib/stack/stack.ts                  stack composition
lib/stack/instance.ts               instance, static IP, user data rendering
lib/stack/bucket.ts                 private retained bucket
lib/stack/dns.ts                    optional Route 53 A record
lib/stack/outputs.ts                six stack outputs
lib/stack/constants.ts              stack-only constants (ports, snapshot, SSH)
lib/stack/types.ts                  stack resource and props contracts
lib/user-data/assets.ts             reads assets/
lib/user-data/constants.ts          asset names, paths, placeholders, markers
lib/user-data/template.ts           single token table and substitution
lib/user-data/manifest.ts           installed file targets, modes, Caddyfile variants
lib/user-data/heredoc.ts            heredoc writer for installed files and wrapper
lib/user-data/render.ts             cloud-init user data orchestration
lib/user-data/compress.ts           gzip/base64 16 KB Lightsail wrapper
lib/user-data/types.ts              user-data contracts
assets/bootstrap.sh                 root bash bootstrap
assets/opencode-common.sh           shared shell helpers: inlined in bootstrap, sourced by update
assets/Caddyfile                    Caddy site config for automatic HTTPS and streaming proxy
assets/Caddyfile.http               Caddy plain HTTP port 80 config for tlsMode=http
assets/fetch-secrets.sh             fetch or create secrets.env
assets/update.sh                    upgrade OpenCode, restart unit, health check
assets/backup-sync.sh               nightly SQLite/config backup, sync, retention
assets/opencode-backup.cron         cron.d schedule for nightly backup
assets/opencode-secrets.service     oneshot systemd unit for secrets fetch
assets/opencode.service             foreground OpenCode managed service unit
test/                               vitest + CDK assertions + shell syntax checks
```

# Architecture

Bazook runs one OpenCode server on one AWS Lightsail Instance. Caddy is the only public entry point. Lightsail supplies the static IP, snapshots, and private bucket.

## Deployment shape

The CDK stack resolves the target account from `CDK_DEFAULT_ACCOUNT` and the region from `CDK_DEFAULT_REGION`. The region defaults to `eu-west-2`.

```text
CDK stack
├── Lightsail Instance (Ubuntu 24.04, medium_3_0)
│   ├── static IP attached
│   ├── inbound TCP 22, 80, 443 from IPv4 and IPv6
│   ├── daily AutoSnapshot at 03:00 UTC
│   └── user data: POSIX-sh wrapper -> bash bootstrap
│       ├── 2G /swapfile enabled and persisted in /etc/fstab
│       ├── baseline toolchain, GitHub CLI, Docker Engine, Node 24, pnpm 11.24.0
│       ├── Caddy from the official package repository
│       ├── OpenCode installed as ubuntu at a pinned version
│       ├── Workspace /home/ubuntu/workspace owned by ubuntu
│       ├── systemd units: opencode-secrets.service, opencode.service, caddy.service
│       ├── nightly backup job: SQLite .backup and non-secret config to bucket backups/
│       ├── cron: /etc/cron.d/opencode-backup at 04:30 UTC
│       └── login MOTD: /etc/update-motd.d/99-bazook
├── Lightsail Bucket (small_1_0, private, retained, accessible only to the instance)
├── Route 53 A record (optional, only when dnsMode=route53)
└── outputs: PublicIp, Hostname, InstanceName, OpenCodeUrl, BucketName, SshCommand
```

The instance reaches its private bucket through Lightsail instance-to-bucket access. No AWS access keys are stored in the CDK app, template, or user data.

Module responsibilities and code-level contracts are documented in JSDoc at each module. See [Repository layout](#repository-layout) for paths.

## Request path and trust boundaries

A browser or local TUI connects to the public hostname on TCP 443. DNS resolves the hostname to the static IP. Caddy terminates TLS, obtains and renews Let's Encrypt certificates, redirects HTTP to HTTPS, and reverse-proxies requests, including WebSockets and SSE streams, to `127.0.0.1:49374`.

OpenCode binds only to loopback. Caddy adds no authentication layer. OpenCode owns web authentication and pairing. The public network can reach only SSH and Caddy. The bucket and OpenCode server are not public.

On first boot the bootstrap installs AWS CLI v2 and starts a oneshot systemd unit that downloads `secrets.env` from the bucket. If the object does not exist, the unit generates an `OPENCODE_PASSWORD` and uploads it. The bootstrap then configures the OpenCode managed service as `ubuntu` on `127.0.0.1:49374` with that fetched password and starts the service.

## First boot and secrets

Lightsail prepends its own `#!/bin/sh` prefix to user data. The rendered user data uses a POSIX wrapper that launches the bash bootstrap. The wrapper contract lives in `lib/user-data/`.

During first boot the bootstrap does the following:

1. Logs to `/var/log/opencode-bootstrap.log`. The same log is visible in the instance console output.
2. Configures a persistent 2G `/swapfile` with a `dd` fallback when `fallocate` is unavailable. It enables the swap file with `swapon` and `/etc/fstab`.
3. Installs `ca-certificates`, `curl`, `unzip`, and `openssl`. It then installs the baseline toolchain: `git`, `build-essential`, `python3`, `jq`, `ripgrep`, `libstdc++6`, and `libgcc-s1`. It also installs `sqlite3` and `cron` for nightly backups. It adds official package repositories for Caddy, Docker Engine with the Compose plugin, and GitHub CLI (`gh`), enables `docker.service`, and adds `ubuntu` to the `docker` group. `tmux` is not installed.
4. Installs Caddy from the official Caddy package repository, including the Cloudsmith GPG key and apt source. It keeps the package from running its default site until the configured Caddyfile is in place.
5. Installs AWS CLI v2 from the official installer when `aws` is missing.
6. Installs Node.js 24 from NodeSource and pnpm 11.24.0 globally.
7. Creates `/opt/opencode`, `/opt/opencode/bin`, the root-owned backup directory `/opt/opencode/backups` with mode `0700`, the root-owned `/var/log/opencode-backup.log` with mode `0640`, and the persistent Workspace `/home/ubuntu/workspace` owned by `ubuntu:ubuntu`. It preconfigures no repositories, GitHub credentials, or Git commit identity.
8. Installs OpenCode from the official installer at `https://opencode.ai/v2/install` as `ubuntu`, pinned with `--version <opencodeVersion> --no-modify-path`. The binary is `/home/ubuntu/.opencode/bin/opencode`. The bootstrap verifies the installed version and adds `~/.opencode/bin` to the `ubuntu` user `PATH` in `.profile` and `.bashrc`.
9. Writes the helper scripts under `/opt/opencode/bin/`, the systemd units under `/etc/systemd/system/`, `/etc/caddy/Caddyfile` for the configured `tlsMode`, `/etc/cron.d/opencode-backup`, and the login MOTD at `/etc/update-motd.d/99-bazook`. The manifest in `lib/user-data/manifest.ts` defines the targets and modes. The MOTD renders the OpenCode URL, reads `OPENCODE_PASSWORD` from `/opt/opencode/secrets.env` as root at login, reports the live OpenCode version with the pinned version as fallback, shows `opencode.service` and `caddy.service` status, and prints pairing and TUI commands.
10. Validates the Caddyfile with `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`, reloads systemd, enables the OpenCode units, and starts `opencode-secrets.service`.
11. Reads `OPENCODE_PASSWORD` from `/opt/opencode/secrets.env` and initializes the managed service configuration as `ubuntu` with `opencode service set hostname 127.0.0.1`, `opencode service set port 49374`, and `opencode service set password <fetched password>`. The password is never logged.
12. Starts or restarts `opencode.service` and polls `http://127.0.0.1:49374/api/info` with Basic auth `opencode:<password>` until the endpoint is healthy. It logs the unit status and recent journal lines and fails bootstrap if health never passes.
13. After OpenCode is healthy, enables `caddy.service` and starts or reloads it. Caddy binds public TCP 80 and 443 for `hostname`. OpenCode remains bound to `127.0.0.1:49374`.
14. Enables and restarts `cron.service` so `/etc/cron.d/opencode-backup` loads the nightly backup schedule.

`opencode-secrets.service` is a `Type=oneshot` unit with `RemainAfterExit=yes`, ordered after `network-online.target`. It runs `fetch-secrets.sh`, which does the following:

- Retries `aws s3api head-bucket` for up to 10 minutes with 40 attempts, 15 seconds apart, while the Lightsail bucket becomes reachable.
- Downloads `s3://<BucketName>/secrets.env` to `/opt/opencode/secrets.env` when the object exists. Reboots and replacement instances reuse the same `OPENCODE_PASSWORD` through this path.
- When the object is absent (404), generates `OPENCODE_PASSWORD=$(openssl rand -hex 32)`, writes `/opt/opencode/secrets.env`, and uploads it to the bucket. It never overwrites an existing bucket object.
- Fails on any error other than a missing object and enforces mode `0600` on the local secrets file.

No secret values are embedded in CDK context, the CloudFormation template, or user data. The password is generated on the instance and stored only in the bucket and local secrets file.

## Runtime supervision and configuration

- **OpenCode binary:** `/home/ubuntu/.opencode/bin/opencode`, installed as `ubuntu` from the official curl installer at the `opencodeVersion` context value. The curl layout lets `opencode upgrade` detect the curl install method later.
- **Managed service configuration:** `/home/ubuntu/.config/opencode/service.json`, mode `0600`, owned by `ubuntu`. First boot initializes hostname `127.0.0.1`, port `49374`, and the password from `OPENCODE_PASSWORD`. The service registers itself under `/home/ubuntu/.local/state/opencode/service.json`. That registration lets `opencode pair` discover the service while `opencode.service` runs.
- **Systemd supervision:** `opencode.service` runs `/home/ubuntu/.opencode/bin/opencode serve --service` in the foreground as `ubuntu` with `HOME=/home/ubuntu`, XDG directories under the home directory, `WorkingDirectory=/home/ubuntu/workspace`, `Restart=always`, and `RestartSec=5`. It has `Requires=opencode-secrets.service` and is ordered `After=network-online.target opencode-secrets.service`. The service environment loads provider credentials from `EnvironmentFile=/opt/opencode/secrets.env`. Provider keys are never stored in CDK context, the template, or user data. Add provider keys to that root-owned file and restart the unit, or use OpenCode's own authentication.
- **Caddy:** `/etc/caddy/Caddyfile` uses the configured `hostname` as the site address. This enables Caddy automatic HTTPS with Let's Encrypt and HTTP-to-HTTPS redirects on public TCP 80 and 443. Caddy reverse-proxies to `127.0.0.1:49374` with `flush_interval -1` for WebSocket and SSE streaming. Caddy has no auth layer.
- **Logs:** Bootstrap logs to `/var/log/opencode-bootstrap.log`. Systemd units log to journald with `journalctl -u opencode.service`, `journalctl -u opencode-secrets.service`, and `journalctl -u caddy`. The OpenCode server uses `SyslogIdentifier=opencode`.
- **Lifecycle caveat:** Systemd supervises the managed service. Use `systemctl` for start, stop, and restart. OpenCode `service get`, `service set`, and `service status` commands read and write the same managed service configuration and registration. `service set` stops the running background process it finds. Stop `opencode.service` first when you deliberately change service config, then start it again. OpenCode managed-service mode is an internal contract. Verify commands and behavior after upgrades.

## Backup and recovery model

Bazook keeps two independent recovery layers. Lightsail AutoSnapshot captures the whole instance daily at 03:00 UTC with the Lightsail default seven-day window. The local backup job captures OpenCode state and non-secret configuration nightly at 04:30 UTC and copies the artifacts to the bucket.

The backup job produces two artifact types. `opencode-db-<UTC stamp>.db` is a SQLite-consistent copy of the OpenCode database. It includes sessions and provider credentials and must be treated as a secret. `opencode-config-<UTC stamp>.tar.gz` contains only non-secret config files and excludes `service.json` and `cli.json`.

The bucket retains `secrets.env`, database backups, and config archives when the stack is destroyed. That retention lets a replacement instance reuse the same password and lets operators restore state from bucket backups. Lightsail bucket names are globally unique, so a redeploy with the same `bucketName` fails while the retained bucket still exists. Delete the old bucket or deploy with a different `bucketName`.

Operator procedures for backups, restore, updates, password rotation, and teardown live in `docs/runbook.md`.

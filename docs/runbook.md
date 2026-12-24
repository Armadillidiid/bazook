# Runbook

Use this runbook to deploy, inspect, back up, restore, update, and destroy a deployment. Run commands on the instance through SSH unless a step says otherwise. Replace placeholders such as `<PublicIp>`, `<Hostname>`, and `<BucketName>` with your stack outputs.

## Before you deploy

- Use Node.js 24 and pnpm 11.
- Install AWS CLI v2 with credentials for the target account.
- Set `CDK_DEFAULT_ACCOUNT` to the target account ID. `CDK_DEFAULT_REGION` is optional and defaults to `eu-west-2`.
- Bootstrap CDK in that account and region: `pnpm cdk bootstrap aws://$CDK_DEFAULT_ACCOUNT/${CDK_DEFAULT_REGION:-eu-west-2}`.
- A fresh deployment creates the private Lightsail bucket in the `OpenCodeLightsail` stack. If a retained bucket from an earlier deployment or another prior bucket already exists, import it into `OpenCodeLightsail` first (see [Bucket access and existing buckets](#bucket-access-and-existing-buckets)).
- Get the regional Lightsail default key pair for SSH. Download it from the Lightsail console if needed.
- Prepare a DNS zone for `hostname`. Use any provider in manual mode, or a Route 53 hosted zone ID for `dnsMode=route53`.

## Configure and deploy

### Configuration reference

Every setting has a default. Override any key with `-c key=value`.

| Key                   | Default                        | Purpose                                                                                   |
| --------------------- | ------------------------------ | ----------------------------------------------------------------------------------------- |
| `hostname`            | `opencode.example.com`         | Public FQDN without scheme.                                                               |
| `instanceName`        | `opencode-lightsail`           | Lightsail resource name prefix.                                                           |
| `bundleId`            | `medium_3_0`                   | Instance size. Changing it replaces the instance.                                         |
| `blueprintId`         | `ubuntu_24_04`                 | OS image. Changing it replaces the instance.                                              |
| `availabilityZone`    | `<region>a`                    | Availability zone in the resolved region.                                                 |
| `opencodeVersion`     | `2.6.4`                        | Pinned OpenCode version installed at first boot.                                          |
| `dnsMode`             | `manual`                       | `manual` creates no DNS resources. `route53` creates an A record.                         |
| `tlsMode`             | `auto`                         | `auto` enables Caddy automatic HTTPS for `hostname`. `http` serves plain HTTP on port 80. |
| `hostedZoneId`        | none                           | Required when `dnsMode=route53`. Route 53 hosted zone ID.                                 |
| `recordName`          | `<hostname>`                   | Optional Route 53 record FQDN. Used only in `route53` mode.                               |
| `bucketName`          | `opencode-lightsail-<account>` | Private retained bucket in `OpenCodeLightsail`; independent of `instanceName`.            |
| `backupRetentionDays` | `30`                           | Days to keep local and bucket backups. Accepts an integer from 1 to 3650.                 |

The deployment account comes from `CDK_DEFAULT_ACCOUNT` and is required. The region comes from `CDK_DEFAULT_REGION` and defaults to `eu-west-2`. The availability zone defaults to `<region>a` and must belong to the resolved region.

The default bucket name is deterministic (`opencode-lightsail-<account>`) and does not change when `instanceName` changes. The single `OpenCodeLightsail` stack creates the instance and the private retained bucket, with declarative `ResourcesReceivingAccess` granting the instance access. `pnpm deploy` deploys the stack for a fresh install. An existing retained bucket must be imported first (see [Bucket access and existing buckets](#bucket-access-and-existing-buckets)).

The deploy prints six outputs: `PublicIp`, `BucketName`, `Hostname`, `InstanceName`, `OpenCodeUrl`, and `SshCommand`. `OpenCodeUrl` is `https://<hostname>`. Caddy serves that URL once DNS points the hostname at the static IP. With `-c tlsMode=http`, Caddy serves plain HTTP on port 80 and the stack outputs `OpenCodeUrl = http://<PublicIp>`.

### Deploy

The CDK CLI populates `CDK_DEFAULT_ACCOUNT` and `CDK_DEFAULT_REGION` from the active profile. Set them in the shell to override the target account or region.

Run the checks and deploy with the defaults:

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm lint
pnpm synth
pnpm deploy --profile <your-profile>
```

Deploy with a hostname override:

```bash
pnpm deploy --profile <your-profile> -c hostname=<your-domain>
```

Deploy without a domain over plain HTTP for temporary testing or trusted networks:

```bash
pnpm deploy --profile <your-profile> -c tlsMode=http
```

Deploy with Route 53 managing the A record in an existing hosted zone:

```bash
pnpm deploy --profile <your-profile> \
  -c dnsMode=route53 -c hostedZoneId=Z1234567890ABC
```

Override the Route 53 record name with a bare FQDN:

```bash
pnpm deploy --profile <your-profile> \
  -c dnsMode=route53 -c hostedZoneId=Z1234567890ABC \
  -c hostname=opencode.example.com -c recordName=opencode.example.com
```

`hostedZoneId` is required when `dnsMode=route53`. In `manual` mode no DNS resources are created, and CDK ignores supplied DNS settings. The Route 53 record points the record name at the stack static IP.

### Bucket access and existing buckets

A fresh `pnpm deploy` creates the private bucket in the single `OpenCodeLightsail` stack with `ResourcesReceivingAccess: [instance.instanceName]`, private `AccessRules`, bundle `small_1_0`, and retain policies. CloudFormation applies the access declaration as the bucket and instance are created, so no manual grant is required. `fetch-secrets.sh` retries while the bucket becomes reachable and access propagates.

If a retained bucket from an earlier deployment or another prior bucket already exists, import it into `OpenCodeLightsail` before deploying:

```bash
pnpm cdk deploy --import-existing-resources --profile <your-profile>
```

Use `pnpm cdk import --profile <your-profile>` instead only when the `OpenCodeLightsail` stack already exists and you are adopting a resource into it. The bucket name must match the configured `bucketName` (default `opencode-lightsail-<account>`), and the stack keeps the bucket with `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`.

Import does not validate property values and does not apply template updates. After import, run a follow-up deploy and check drift and bucket access before relying on the instance:

```bash
pnpm deploy --profile <your-profile>
pnpm diff --profile <your-profile>
aws lightsail get-buckets --region eu-west-2
```

Wait for bootstrap and verify access on the instance. If the access declaration did not apply to the imported bucket and bootstrap is still retrying on `AccessDenied`, apply the manual grant in [Resize or replace the instance (optional)](#resize-or-replace-the-instance-optional).

### Resize or replace the instance (optional)

Changing `bundleId` or `blueprintId` in CDK context replaces the Lightsail instance. A same-name replacement likely does not re-apply bucket access automatically, so this path is optional and manual.

Grant the new instance bucket access promptly:

```bash
aws lightsail set-resource-access-for-bucket \
  --bucket-name <BucketName> \
  --resource-name <InstanceName> \
  --access allow \
  --region <region>
```

Replace `<region>` with the deployment region, `eu-west-2` by default. Run the command as soon as the new instance exists while `opencode-secrets.service` and `fetch-secrets.sh` retry. Bootstrap retries `head-bucket` for up to 10 minutes and retries `AccessDenied` while access propagates. If first boot times out because the grant was late, grant access and then replace or recover the instance as appropriate; do not assume the retry loop resumes after bootstrap fails. Check `/var/log/opencode-bootstrap.log` and `opencode-secrets.service` state.

The bucket retains `secrets.env` and OpenCode database and config backups across replacement, so the replacement instance reuses the same password and can restore OpenCode state manually over SSH using [Restore state from bucket backups](#restore-state-from-bucket-backups). Workspace `/home/ubuntu/workspace` is not backed up by the stack; its canonical backup is upstream git. AutoSnapshots belong to the old instance and are deleted when it is replaced. Run a final backup before replacing if you need state newer than the last nightly backup.

### DNS and TLS modes

In the default `tlsMode=auto`, Caddy uses the configured `hostname` as its site address. Caddy listens publicly on TCP 80 and 443, redirects HTTP to HTTPS, obtains and renews Let's Encrypt certificates with HTTP-01, and proxies WebSocket and SSE traffic to `127.0.0.1:49374`. OpenCode stays on loopback. Caddy adds no authentication layer.

The stack opens inbound TCP 22, 80, and 443 for IPv4 and IPv6. Public HTTPS also requires a DNS record for `hostname` that points at the `PublicIp` output.

With `tlsMode=http`, Caddy uses a `:80` catch-all site and proxies to `127.0.0.1:49374`. It does not request certificates and does not use `hostname`. There is no TLS. Use this mode only for testing or trusted networks.

In `manual` DNS mode, create an `A` record at any DNS provider:

- Name: the configured `hostname`, for example `opencode.example.com`.
- Type: `A`.
- Value: the stack `PublicIp` output.
- TTL: the provider default or 300 seconds.

For Cloudflare, set the record to **DNS only** (grey cloud), not proxied (orange cloud). Let's Encrypt HTTP-01 validation must reach Caddy on port 80. Caddy retries certificate issuance until DNS resolves to the static IP.

In `route53` mode, CDK creates one `A` record in the supplied hosted zone with the name `recordName` (default `hostname`) that points at the static IP. CDK manages only the record, not the hosted zone.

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

`curl -I http://<Hostname>` should redirect to HTTPS. `curl -I https://<Hostname>` should return a valid certificate response. Live acceptance of HTTPS, web login, pairing, and TUI connections requires a deployed Lightsail instance and a DNS record that points at it. Local `pnpm test` and `pnpm synth` only verify configuration and synthesized templates.

## Connect and inspect

### Login MOTD

An interactive SSH login prints the MOTD with the OpenCode URL, `OPENCODE_PASSWORD`, service status, workspace path, and pairing and TUI commands. Non-interactive commands such as `scp` and `ssh host command` still run the MOTD script as root but PAM does not display its text.

### GitHub CLI, Docker, and Git identity

Bootstrap installs GitHub CLI (`gh`) and Docker Engine with the Compose plugin. Docker runs as a system service and `ubuntu` is in the `docker` group; open a fresh SSH session after group changes before running `docker` commands. Authenticate GitHub CLI as `ubuntu` when needed:

```bash
gh auth login
gh auth setup-git
```

Bootstrap does not configure a Git commit identity. Set `ubuntu`'s name and email so commits match the linked GitHub account; otherwise git derives an unattributed address such as `ubuntu@<hostname>`, which can block providers such as Vercel:

```bash
git config --global user.name "<your-name>"
git config --global user.email "<github-email>"
```

### Check server health

```bash
sudo bash -c 'set -a; . /opt/opencode/secrets.env; set +a; curl -fsS -u "opencode:${OPENCODE_PASSWORD}" http://127.0.0.1:49374/api/info'
```

A healthy server returns HTTP 200 with JSON server info. Unauthenticated requests are rejected.

### Sign in from a browser

Open `https://<Hostname>` in a browser and sign in with `OPENCODE_PASSWORD` from `sudo cat /opt/opencode/secrets.env` on the instance. No pairing is required for password login.

### Create a pairing link

SSH to the instance as `ubuntu` and run `opencode pair` against the configured public URL:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
opencode pair --url https://<Hostname>
```

`opencode pair` uses the running managed service registration to mint a one-time link or QR code that points at `https://<Hostname>`. Links are single-use and expire after a few minutes. Open the link or scan the QR code in the browser to receive a signed-in session. Paired sessions persist across reconnects until you change the server password. Changing the password revokes all paired sessions. Public HTTPS at `https://<Hostname>` is served by Caddy once DNS points at the static IP.

### Connect from a local TUI

Connect a local TUI directly to the public HTTPS endpoint with the server password:

```bash
OPENCODE_PASSWORD='<password>' opencode --server https://<Hostname>
```

No pairing is needed for the TUI. Sessions, tools, and shell commands run on the instance. A local and remote version mismatch warns instead of disconnecting.

If public HTTPS is unavailable, forward the loopback OpenCode port over SSH and use `http://127.0.0.1:49374` as a fallback:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem -L 49374:127.0.0.1:49374 ubuntu@<PublicIp>
OPENCODE_PASSWORD='<password>' opencode --server http://127.0.0.1:49374
```

### Inspect status, logs, and secrets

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

Connect with the `SshCommand` output:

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

`/opt/opencode/secrets.env` is mode `0600` and contains `OPENCODE_PASSWORD`. Treat it and the bucket object as secrets:

```bash
sudo cat /opt/opencode/secrets.env
aws s3 ls s3://<BucketName>/ --region eu-west-2
aws s3 cp s3://<BucketName>/secrets.env - --region eu-west-2
```

## Back up and restore

### Backup schedule and behavior

Two independent recovery layers exist:

1. A Lightsail AutoSnapshot of the whole instance daily at 03:00 UTC, with the Lightsail default seven-day snapshot window.
2. A nightly OpenCode state backup at 04:30 UTC, after the AutoSnapshot, run as root by `/etc/cron.d/opencode-backup`.

The backup script `/opt/opencode/bin/backup-sync.sh` does the following:

- Creates `/opt/opencode/backups/opencode-db-<UTC stamp>.db` with `sqlite3 <db> ".backup ..."` for an online, SQLite-consistent copy. It writes to a temporary file, enforces mode `0600`, and renames the file into place. Temporary files are removed on error. A missing OpenCode database fails with a non-zero exit and a clear log entry.
- Archives only non-secret config files from `/home/ubuntu/.config/opencode` (`opencode.json`, `opencode.jsonc`, and `config.json` when present) to `/opt/opencode/backups/opencode-config-<UTC stamp>.tar.gz`. It explicitly excludes `service.json` and `cli.json` and skips the archive when no config files exist.
- Syncs `opencode-db-*.db` and `opencode-config-*.tar.gz` to `s3://<BucketName>/backups/` in `eu-west-2` with the instance bucket access. The local backup directory is root-owned and mode `0700`.
- Verifies each freshly uploaded database and config artifact with `aws s3api head-object` and compares `ContentLength` to the local file size before pruning. A sync or verification failure exits non-zero and prunes nothing.
- After successful verification, prunes local artifacts and bucket objects older than `backupRetentionDays` with `aws s3api list-objects-v2` and `jq`. It prunes only recognized backup artifact names, never prunes the newest valid database/config set or `secrets.env`, and leaves unrelated objects untouched.
- Logs every action to `/var/log/opencode-backup.log` and exits non-zero on SQLite, archive, list, prune, or sync failures.

Run the job or a no-mutation dry run manually:

```bash
sudo /opt/opencode/bin/backup-sync.sh
sudo DRY_RUN=1 /opt/opencode/bin/backup-sync.sh
sudo DRY_RUN=1 RETENTION_DAYS=7 /opt/opencode/bin/backup-sync.sh
```

`DRY_RUN=1` creates no local artifacts or directories, logs what it would create and sync, and calls `aws s3 sync --dryrun`. It deletes nothing locally or in the bucket. `RETENTION_DAYS` overrides the configured `backupRetentionDays` for one run. The configured value is written into the rendered script at first boot. Changing the context value requires replacing the instance or using the environment override for one run.

### Backup inventory and secret handling

- `s3://<BucketName>/secrets.env`: generated server password. It is retained across instance replacement and is not part of the database or config backups.
- `opencode-db-<UTC stamp>.db`: full OpenCode SQLite state. It contains sessions and provider credentials or OAuth tokens configured through OpenCode. Treat every database backup as a secret.
- `opencode-config-<UTC stamp>.tar.gz`: non-secret configuration files only. Secrets such as `service.json` and `cli.json` are excluded.
- The Lightsail bucket is private, lives in the `OpenCodeLightsail` stack, and is retained across stack deletion. Bucket access is declared with `ResourcesReceivingAccess`; an imported bucket may need a follow-up deploy and drift check, and a replacement instance may need the optional manual grant. Anyone with bucket or instance access can read the password, database, and provider credentials.
- The workspace is not backed up. Its canonical backup is upstream git.

### Restore a whole instance from a Lightsail snapshot

Use this procedure after disk corruption or a failed instance. Data written after the snapshot time is lost.

1. In the Lightsail console, choose Snapshots, select an automatic snapshot of the instance, and create a new instance from it in `eu-west-2`.
2. Detach the static IP from the old instance if it is still attached. Attach `<InstanceName>-ip` (the stack static IP) to the new instance. The public address and DNS record stay unchanged.
3. SSH in with the `SshCommand` key and verify the stack:

```bash
sudo systemctl status opencode-secrets.service opencode.service caddy --no-pager
sudo tail -n 100 /var/log/opencode-bootstrap.log
sudo bash -c 'set -a; . /opt/opencode/secrets.env; set +a; curl -fsS -u "opencode:${OPENCODE_PASSWORD}" http://127.0.0.1:49374/api/info'
```

The snapshot contains local backups, secrets, config, and the workspace as of the snapshot time.

### Restore state from bucket backups

Use this procedure to restore OpenCode sessions and configuration into a fresh instance while reusing the retained bucket secrets. The bucket keeps `secrets.env`, so the fresh instance boots with the same password. On a fresh deploy, declarative `ResourcesReceivingAccess` grants the new instance bucket access automatically; a replacement instance may need the manual grant from [Resize or replace the instance (optional)](#resize-or-replace-the-instance-optional). Bootstrap recreates the managed service configuration.

1. Deploy or redeploy `OpenCodeLightsail` with the same bucket configuration and wait for bootstrap to finish. If the bucket already exists from a retained or prior deployment, import it into the stack first (see [Bucket access and existing buckets](#bucket-access-and-existing-buckets)) and check access after the deploy and drift check. Verify OpenCode is healthy.
2. SSH in, stop OpenCode, and list available backups:

```bash
sudo systemctl stop opencode.service
aws s3 ls s3://<BucketName>/backups/ --region eu-west-2
```

3. Copy and install the chosen database backup, preserving ownership for `ubuntu`:

```bash
sudo aws s3 cp s3://<BucketName>/backups/opencode-db-<STAMP>.db /tmp/opencode-restore.db --region eu-west-2
sudo sqlite3 /tmp/opencode-restore.db 'PRAGMA integrity_check;'
sudo chown ubuntu:ubuntu /tmp/opencode-restore.db
sudo chmod 0600 /tmp/opencode-restore.db
sudo install -d -m 0700 -o ubuntu -g ubuntu /home/ubuntu/.local/share/opencode
sudo mv /home/ubuntu/.local/share/opencode/opencode.db /home/ubuntu/.local/share/opencode/opencode.db.pre-restore 2>/dev/null || true
sudo rm -f /home/ubuntu/.local/share/opencode/opencode.db-wal /home/ubuntu/.local/share/opencode/opencode.db-shm
sudo install -m 0600 -o ubuntu -g ubuntu /tmp/opencode-restore.db /home/ubuntu/.local/share/opencode/opencode.db
```

`PRAGMA integrity_check;` must return `ok` before you continue. If it does not, stop and pick another backup.

4. If a config archive is present, inspect it and extract only allowlisted non-secret config files (`opencode.json`, `opencode.jsonc`, `config.json`). Leave `service.json` and `cli.json` untouched. If no config archive exists for the stamp, skip this step:

```bash
sudo aws s3 cp s3://<BucketName>/backups/opencode-config-<STAMP>.tar.gz /tmp/opencode-config.tar.gz --region eu-west-2
sudo tar -tzf /tmp/opencode-config.tar.gz
sudo install -d -m 0700 -o ubuntu -g ubuntu /home/ubuntu/.config/opencode
sudo tar -xzf /tmp/opencode-config.tar.gz -C /home/ubuntu/.config/opencode
sudo chown -R ubuntu:ubuntu /home/ubuntu/.config/opencode
```

5. Remove temporary files, restart OpenCode, and verify health:

```bash
sudo rm -f /tmp/opencode-restore.db /tmp/opencode-config.tar.gz
sudo systemctl start opencode.service
sudo systemctl status opencode.service --no-pager
sudo bash -c 'set -a; . /opt/opencode/secrets.env; set +a; for i in $(seq 1 60); do if curl -fsS -u "opencode:${OPENCODE_PASSWORD}" http://127.0.0.1:49374/api/info; then exit 0; fi; sleep 2; done; exit 1'
```

If the health check fails, inspect the service log:

```bash
sudo journalctl -u opencode.service -n 100 --no-pager
```

Provider credentials stored inside the restored database may still require re-authentication if they were revoked downstream.

## Update OpenCode

Run the on-instance update script as root. Without an argument, `opencode upgrade` installs the latest release. With an argument, the script installs that version:

```bash
sudo /opt/opencode/bin/update.sh
sudo /opt/opencode/bin/update.sh 2.6.4
```

The script sources `/opt/opencode/bin/opencode-common.sh`, checks for root, reads `OPENCODE_PASSWORD` from `/opt/opencode/secrets.env`, and verifies the curl-layout binary at `/home/ubuntu/.opencode/bin/opencode`. It runs `opencode upgrade` as `ubuntu` with the correct `HOME` and `PATH` so the curl install method is detected. It verifies the resulting version, restarts `opencode.service`, polls the authenticated `/api/info` endpoint with a timeout, and exits non-zero with unit status and journal hints on failure.

Run a manual update in a browser SSH session as `ubuntu`:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
opencode upgrade
sudo systemctl restart opencode.service
sudo systemctl status opencode.service --no-pager
sudo journalctl -u opencode.service -n 100 --no-pager
```

Then run the authenticated health check from [Check server health](#check-server-health). Changing `opencodeVersion` in CDK context changes only the first-boot user data of a replacement instance. Use this update script or the manual steps for an existing instance.

### Change the server password

Rotating the password revokes every paired session because session tokens are signed with a key derived from the server password. Change it deliberately.

Stop the unit first, update OpenCode's managed service config, update the local and bucket secrets so bootstrap and health checks stay in sync, then start the unit and run the health check with the new password. Run the `opencode service set password` command as `ubuntu`.

```bash
sudo systemctl stop opencode.service
opencode service set password '<new-password>'
sudo sed -i "s/^OPENCODE_PASSWORD=.*/OPENCODE_PASSWORD=<new-password>/" /opt/opencode/secrets.env
sudo chown root:root /opt/opencode/secrets.env
sudo chmod 0600 /opt/opencode/secrets.env
sudo aws s3 cp /opt/opencode/secrets.env s3://<BucketName>/secrets.env --region eu-west-2
sudo systemctl start opencode.service
sudo systemctl status opencode.service --no-pager
sudo bash -c 'set -a; . /opt/opencode/secrets.env; set +a; curl -fsS -u "opencode:${OPENCODE_PASSWORD}" http://127.0.0.1:49374/api/info'
```

`opencode service set password` writes `/home/ubuntu/.config/opencode/service.json`. The managed service uses the password from that file. Bootstrap, health checks, and the update script use `/opt/opencode/secrets.env` and the bucket copy. Update all three deliberately. Preserve any provider keys in `secrets.env` when you edit it. The `sed` expression assumes one `OPENCODE_PASSWORD` line and a password without `/` or `&`, for example the output of `openssl rand -hex 32`.

## Teardown and redeploy

Before destroying the stack, run a final backup on the instance if you want state newer than the last nightly backup. This is manual and optional:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
sudo /opt/opencode/bin/backup-sync.sh
```

Destroy the stack:

```bash
pnpm destroy --profile <your-profile>
```

`pnpm destroy` destroys the single `OpenCodeLightsail` stack. It removes the instance, static IP, DNS record, and AutoSnapshots. The private bucket is retained and stays behind with `secrets.env`, database backups, and config archives. The stack has no termination protection.

To redeploy with the same durable state:

1. Import the retained bucket into the new stack before deploying (see [Bucket access and existing buckets](#bucket-access-and-existing-buckets)):

   ```bash
   pnpm cdk deploy --import-existing-resources --profile <your-profile>
   ```

2. Follow with a deploy using the same bucket configuration and context values such as `-c hostname=...`, then check drift:

   ```bash
   pnpm deploy --profile <your-profile>
   pnpm diff --profile <your-profile>
   ```

   Import does not validate property values. Check drift and bucket access after deploy.
3. Confirm the new instance has bucket access. If access is missing after the import or an instance replacement, run the manual grant from [Resize or replace the instance (optional)](#resize-or-replace-the-instance-optional) while bootstrap retries.
4. Bootstrap fetches the existing `secrets.env` and reuses the same `OPENCODE_PASSWORD`.
5. The new stack gets a new `PublicIp`. In manual DNS mode, update the `A` record to the new `PublicIp`; Route 53 mode updates the record automatically.
6. If you need OpenCode sessions/config, restore manually from the bucket backups using [Restore state from bucket backups](#restore-state-from-bucket-backups).

Redeploying without importing the retained bucket first attempts to create a bucket with the same default name in the new stack and fails.

Only if you intend to decommission the retained bucket after the stack is destroyed, purge its objects and delete it manually:

```bash
aws s3 rm s3://<BucketName> --recursive --region eu-west-2
aws lightsail delete-bucket --bucket-name <BucketName> --force-delete --region eu-west-2
```

Deleting the bucket permanently loses `secrets.env` and all backups. A later fresh deploy with a newly created bucket generates a fresh password.

## Cost levers

- **Instance bundle (`bundleId`):** Defaults to `medium_3_0`. A smaller Lightsail bundle lowers the monthly price if builds fit. A larger bundle adds memory and CPU. Changing `bundleId` or `blueprintId` replaces the instance.
- **Bucket size and retention:** The `OpenCodeLightsail` private bucket uses Lightsail `small_1_0`. Keep `backupRetentionDays` modest, with a default of 30, to cap the number and size of database and config artifacts retained locally and in the bucket. Workspace git repositories are not backed up here. Their canonical backup is upstream git.
- **DNS mode:** `manual` creates no DNS resources in the stack. `route53` creates one A record in an existing hosted zone. Standard Route 53 query and hosted zone charges apply if you do not already pay for that zone.
- **Snapshots and static IP:** Automatic daily snapshots use the Lightsail default seven-day window and are deleted with the instance; they are not durable across stack deletion. Extra manual snapshots or additional instances add cost. The static IP has no extra charge while it is attached to a running instance. Destroying the stack releases it; redeploy creates a new one.

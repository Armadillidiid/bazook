# Bazook: OpenCode on AWS Lightsail

Bazook deploys a persistent [OpenCode](https://opencode.ai) server on one AWS Lightsail instance with AWS CDK. Browser and terminal clients connect over HTTPS while sessions, tools, and shell commands keep running on the instance.

## Architecture

```mermaid
flowchart LR
  B["Browser"] -->|"HTTPS + WebSocket"| C["Caddy"]
  T["Local TUI"] -->|"HTTPS"| C
  DNS["DNS A record<br/>manual or Route 53"] -.-> C
  subgraph LS["Lightsail instance"]
    C --> OC["OpenCode server<br/>127.0.0.1:49374"]
    OC --> DB[("SQLite state")]
    OC --> WS[("Workspace")]
    OC -->|"04:30 UTC backup"| BK["backups/"]
  end
  BK -->|"cron sync"| S3[("Lightsail bucket<br/>retained")]
  S3 -->|"existing secrets.env"| SEC["secrets.env"]
  SEC -->|"new secrets.env"| S3
  SNAP["Daily AutoSnapshot<br/>03:00 UTC"] -.-> DB
```

Caddy is the public application entry point. It terminates TLS, redirects HTTP to HTTPS, and proxies WebSocket and SSE traffic to OpenCode on `127.0.0.1:49374`.

## Requirements

- Node.js 24 and pnpm 11.
- AWS CLI v2 with credentials for the target AWS account.
- AWS CDK bootstrapped in the target account and region.
- A DNS zone for `hostname`.

## Deploy

Every setting has a default. The [configuration reference](docs/runbook.md#configuration-reference) lists all context keys and deploy modes. A fresh deployment creates the `BazookLightsail` stack, the instance, and the retained private bucket.

1. Install dependencies and deploy. Set `hostname` to your domain.

```bash
pnpm install
pnpm deploy --profile <profile> -c hostname=<your-domain>
```

2. Point DNS at the static IP.

Read the stack outputs. The deploy prints `PublicIp`, `Hostname`, `InstanceName`, `OpenCodeUrl`, `BucketName`, and `SshCommand`.

In the default `manual` DNS mode, create an `A` record for `Hostname` that points to `PublicIp`. For Cloudflare, keep the record DNS-only (grey cloud). Caddy needs port 80 for Let's Encrypt HTTP-01 validation.

With `dnsMode=route53`, CDK creates the `A` record in your hosted zone. With `tlsMode=http`, the stack serves plain HTTP on port 80 without TLS or hostname validation. Use `tlsMode=http` only for no-domain testing or trusted networks.

3. Verify HTTPS.

Caddy obtains a certificate after DNS resolves to the static IP. Bootstrap must finish before the server is healthy.

```bash
curl -I http://<Hostname>
curl -I https://<Hostname>
```

The HTTP request redirects to HTTPS. The HTTPS request returns a valid certificate response. Bootstrap logs are at `/var/log/opencode-bootstrap.log` on the instance.

## First login

Connect over SSH using the `SshCommand` output:

```bash
ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@<PublicIp>
```

The login prints the Bazook MOTD with the OpenCode URL, server password, service status, workspace path, pairing command, and TUI command.

Read the server password:

```bash
sudo cat /opt/opencode/secrets.env
```

Open `OpenCodeUrl` and sign in with `OPENCODE_PASSWORD`.

Authenticate GitHub CLI with `gh auth login` and `gh auth setup-git` when you need private repositories. See the [runbook](docs/runbook.md#github-cli-docker-and-git-identity) for details.

## Connect clients

- **Browser:** Open `OpenCodeUrl` and sign in with `OPENCODE_PASSWORD`.
- **Pairing link:** Run `opencode pair --url https://<Hostname>` on the instance. Open the printed link or scan the QR code. The link is single-use and expires after a few minutes. Changing the server password revokes paired sessions. See the [OpenCode web docs](https://opencode.ai/docs/cli/web/).
- **Local TUI:** Run `OPENCODE_PASSWORD='<password>' opencode --server https://<Hostname>`. Sessions, tools, and shell commands run on the instance. A client and server version mismatch warns instead of disconnecting. See the [OpenCode CLI docs](https://opencode.ai/docs/cli/).
- **SSH fallback:** If HTTPS is unavailable, forward port `49374` over SSH and connect to `http://127.0.0.1:49374`. See [Connect from a local TUI](docs/runbook.md#connect-from-a-local-tui).

## Update OpenCode

Run the update script on the instance as root. Without an argument, it installs the latest release. With an argument, it installs that version:

```bash
sudo /opt/opencode/bin/update.sh
sudo /opt/opencode/bin/update.sh 2.6.4
```

The script upgrades OpenCode, restarts `opencode.service`, and verifies `/api/info` with the server password.

## Cost


| Resource           | Default configuration                                           |  USD / month                | 
| ------------------ | --------------------------------------------------------------- | --------------------------------- |
| Lightsail instance | `medium_3_0`: 2 vCPU, 4 GB RAM, 80 GB SSD, 4 TB transfer        | $24                               |
| Lightsail bucket   | `small_1_0`: 5 GB storage, 25 GB transfer, private and retained | $1                                |
| Static IP          | Attached to the instance                                        | $0                                |
| AutoSnapshots      | Daily, 7-day window, incremental changed data                   | ~$0     |
| **Total**     | Instance, bucket, static IP, and manual DNS                     | **$25+**   |

See [Lightsail pricing page](https://aws.amazon.com/lightsail/pricing/).

## Teardown

Run a final backup if you want state newer than the last nightly backup:

```bash
sudo /opt/opencode/bin/backup-sync.sh
```

Destroy the stack:

```bash
pnpm destroy --profile <profile>
```

Destroy removes the instance, static IP, Route 53 record, and AutoSnapshots. The private bucket stays with `secrets.env` and backups under `s3://<BucketName>/backups/`. The workspace is not backed up by Bazook. Its canonical backup is upstream Git. The retained bucket continues to bill until you delete it.

Delete the bucket only when you want to discard the password and backups permanently:

```bash
aws s3 rm s3://<BucketName> --recursive --region eu-west-2
aws lightsail delete-bucket --bucket-name <BucketName> --force-delete --region eu-west-2
```

Deleting the bucket permanently loses `secrets.env` and all backups. A fresh deployment creates a new bucket and generates a new password.

## Redeploy FAQ

### How do I redeploy with the same password and sessions?

Import the retained bucket into the new stack before deploying. If the `BazookLightsail` stack already exists, use `pnpm cdk import` instead of `--import-existing-resources`.

```bash
pnpm cdk deploy --import-existing-resources --profile <profile>
pnpm deploy --profile <profile> -c hostname=<your-domain>
pnpm diff --profile <profile>
```

Bootstrap reuses `OPENCODE_PASSWORD` from `s3://<BucketName>/secrets.env`. Update manual DNS to the new `PublicIp`. Route 53 mode updates the record automatically. Restore OpenCode sessions and configuration manually from the bucket backups with [Restore state from bucket backups](docs/runbook.md#restore-state-from-bucket-backups).

### Why does deploy fail because the bucket already exists?

The new stack tried to create `bazook-<account>` while a retained bucket with that name exists. Import the bucket first with the command above, then deploy. See [Bucket access and existing buckets](docs/runbook.md#bucket-access-and-existing-buckets) for the import checks.

### What happens if I change `bundleId` or `blueprintId`?

Changing either value replaces the instance. AutoSnapshots belong to the old instance and are deleted. The workspace does not carry over. The bucket retains its data, but a same-name replacement may not re-apply bucket access automatically. Grant access promptly:

```bash
aws lightsail set-resource-access-for-bucket \
  --bucket-name <BucketName> \
  --resource-name <InstanceName> \
  --access allow \
  --region <region>
```

Replace `<region>` with the deployment region, `eu-west-2` by default. Then restore from bucket backups if you need newer OpenCode state.

### What is the difference between AutoSnapshots and bucket backups?

AutoSnapshots run daily at 03:00 UTC and keep seven days. They restore the same instance and are deleted with it. Bucket backups run nightly at 04:30 UTC, survive stack deletion, and restore the OpenCode database and non-secret configuration into a fresh instance. Database backups contain sessions and provider credentials. Treat them as secrets.

### How do I start with a fresh password and no old state?

Destroy the stack, delete the retained bucket with the commands in [Teardown](#teardown), then deploy again. A fresh bucket generates a new `OPENCODE_PASSWORD`.

## Documentation

- [Runbook](docs/runbook.md): configuration reference, existing bucket import, deploy options, DNS and TLS setup, verification, logs, secrets, backups, restore, updates, password rotation, teardown, and cost levers.
- [Architecture](docs/architecture.md): stack design, request path, first boot, runtime supervision, and backup model.
- [OpenCode documentation](https://opencode.ai/docs/): OpenCode CLI, web UI, and server docs.
- [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/): current prices and overage rates.

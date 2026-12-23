# Bazook: OpenCode on AWS Lightsail

Bazook deploys a persistent OpenCode server on one AWS Lightsail instance with AWS CDK. Connect from a browser or a local TUI while sessions keep running on the instance.

## What you get

- HTTPS through Caddy with automatic Let's Encrypt certificates and WebSocket and SSE streaming.
- OpenCode in managed-service mode under systemd, bound to loopback and protected by OpenCode authentication.
- A static IP and daily Lightsail auto-snapshots for same-instance recovery.
- Nightly SQLite-consistent state backups to a standalone private Lightsail bucket outside the CDK stack. The bucket survives stack deletion and redeployment; access is granted manually after each deploy.
- A pinned OpenCode version, a baseline development toolchain including GitHub CLI and Docker Engine with Compose, swap, and a persistent workspace at `/home/ubuntu/workspace`.
- A colored SSH login MOTD with the OpenCode URL, server password, service status, workspace, and pairing commands.
- Manual DNS or optional Route 53 A record management.

## Requirements

- Node.js 24 and pnpm 11.
- AWS CLI v2 with credentials for the target account.
- `CDK_DEFAULT_ACCOUNT` set to the target AWS account ID. `CDK_DEFAULT_REGION` is optional and defaults to `eu-west-2`.
- CDK bootstrapped in that account and region: `pnpm cdk bootstrap aws://$CDK_DEFAULT_ACCOUNT/${CDK_DEFAULT_REGION:-eu-west-2}`.
- One private Lightsail bucket in the same region, created once outside CDK. The default configured name is `bazook-<account>`; create it with `bundle-id small_1_0`.
- The regional Lightsail default key pair for SSH. Download it from the Lightsail console if needed.
- A DNS zone for `hostname`. Use any provider in manual mode, or a Route 53 hosted zone ID for `dnsMode=route53`.

## Quick start

1. Create the durable Lightsail bucket once if it does not exist:

```bash
export CDK_DEFAULT_ACCOUNT=<your-account-id>
export CDK_DEFAULT_REGION=${CDK_DEFAULT_REGION:-eu-west-2}
aws lightsail create-bucket \
  --bucket-name "bazook-$CDK_DEFAULT_ACCOUNT" \
  --bundle-id small_1_0 \
  --region "$CDK_DEFAULT_REGION"
```

2. Install dependencies, run checks, and deploy. Set `hostname` to your domain. All other settings use defaults.

```bash
pnpm install
pnpm deploy --profile <your-profile> -c hostname=<your-domain>
```

3. Grant the new instance access to the bucket promptly after deploy. First boot waits up to 10 minutes for bucket access while fetching secrets:

```bash
aws lightsail set-resource-access-for-bucket \
  --bucket-name "bazook-$CDK_DEFAULT_ACCOUNT" \
  --resource-name <InstanceName> \
  --access allow \
  --region "$CDK_DEFAULT_REGION"
```

Repeat this grant after every instance replacement or stack redeploy. Use the `BucketName` and `InstanceName` stack outputs if you override the defaults.

4. Read the stack outputs. `OpenCodeUrl` is `https://<Hostname>`. In the default `manual` DNS mode, create an `A` record for your hostname that points at `PublicIp`. For Cloudflare, keep the record DNS-only (grey cloud) so Caddy can complete Let's Encrypt HTTP-01 validation. Caddy obtains the certificate once DNS resolves to the static IP.

5. SSH to the instance with the `SshCommand` output and read `OPENCODE_PASSWORD`:

```bash
sudo cat /opt/opencode/secrets.env
```

## Recovery summary

- Destroying the stack removes the instance, static IP, and AutoSnapshots. The standalone bucket is outside CloudFormation and stays intact.
- Redeploying the stack with the same configuration reuses the same bucket, server password, and backups. Grant bucket access to the new instance after deploy.
- Restore OpenCode state manually from `s3://<BucketName>/backups/` over SSH; see `docs/runbook.md`.
- The workspace is not backed up by Bazook. Its canonical backup is upstream git.
- AutoSnapshots are same-instance recovery only; they are deleted with the instance.

## Connect clients

- **Browser:** Open `OpenCodeUrl` and sign in with `OPENCODE_PASSWORD`.
- **Pairing link:** Run `opencode pair --url https://<Hostname>` on the instance over browser SSH. Open the printed link or scan the QR code. Links are single-use and expire after a few minutes. Changing the server password revokes paired sessions.
- **Local TUI:** Run `OPENCODE_PASSWORD='<password>' opencode --server https://<Hostname>`. Sessions, tools, and shell commands run on the instance. A client and server version mismatch warns instead of disconnecting.

For a no-domain or IP-only deployment, deploy with `-c tlsMode=http`. This mode serves plain HTTP on port 80 and has no TLS. Use it only for testing or trusted networks.

## Documentation

| Document               | Contents                                                                                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `README.md`            | Overview, requirements, quick start, and client connection.                                                                                                |
| `docs/runbook.md`      | Configuration, bucket setup, deploy options, DNS and TLS setup, verification, logs, secrets, backups, restore, updates, password rotation, teardown, cost. |
| `docs/architecture.md` | Stack design, request path, first boot, runtime supervision, and backup model.                                                                             |

# Bazook — OpenCode on AWS Lightsail

## Problem Statement

I want a persistent OpenCode server that runs on AWS Lightsail and is usable from anywhere through the web UI and a local TUI. My laptop should be able to sleep or disconnect while agent sessions keep running. I want the infrastructure reproducible with CDK, cheap enough for personal use, protected by TLS and OpenCode authentication, and recoverable if the instance is lost. I need pairing links from `opencode pair` to work because that is OpenCode's recommended web access flow, and I want to be able to update OpenCode and manage the workspace without recreating the instance.

## Solution

A single `BazookLightsail` CDK stack owns one Lightsail Ubuntu 24.04 instance, its static IP, an optional Route 53 record, the stack outputs, and a private retained Lightsail bucket holding first-boot secrets and nightly OpenCode state backups. The instance hosts a natively installed OpenCode server in managed-service mode under systemd. Caddy terminates HTTPS with Let's Encrypt and reverse-proxies to OpenCode on loopback. Lightsail provides the static IP and daily snapshots. Bucket access is declared directly on the bucket with `ResourcesReceivingAccess: [instance.instanceName]`, so a fresh deployment grants access without manual steps; bootstrap retries while the bucket and access appear. Destroying the stack retains the bucket, and an existing retained or prior bucket can be adopted with the CDK import path before deploy; instance replacement is a documented optional manual access-grant caveat. The instance bootstrap installs a practical development toolchain, a pinned OpenCode version, and a persistent workspace. Web clients sign in with the server password or one-time pairing links generated with `opencode pair --url`; local TUI clients connect with `opencode --server`. Deployment is configured through CDK context with sensible defaults, and DNS can be managed manually or through Route 53.

## User Stories

1. As the operator, I want to configure the deployment through CDK context, so that I do not edit source files for routine changes.
2. As the operator, I want a production-only CDK stack that reads the target account from `CDK_DEFAULT_ACCOUNT` and defaults the region to `eu-west-2`, so that deployment matches the target account without hardcoding it in the repository.
3. As the operator, I want the stack name and resource prefix to be predictable, so that Lightsail resources and outputs are easy to find.
4. As the operator, I want the Lightsail bundle to default to `medium_3_0` but remain configurable, so that I can trade cost for capacity later.
5. As the operator, I want the OS blueprint to default to Ubuntu 24.04 and remain configurable, so that I can adopt a newer image deliberately.
6. As the operator, I want a static IP attached to the instance, so that the public address survives instance restarts.
7. As the operator, I want the public IP, instance name, hostname, bucket name, SSH command, and OpenCode URL printed as stack outputs, so that I can connect and configure DNS without opening the console.
8. As the operator, I want HTTPS automatically provisioned and renewed by Caddy with Let's Encrypt, so that the OpenCode web UI and TUI traffic are encrypted.
9. As the operator, I want the OpenCode server to listen only on loopback, so that Caddy is the only public entry point.
10. As the operator, I want inbound TCP 22, 80, and 443 open to IPv4 and IPv6 as chosen, so that SSH and Caddy HTTP-01/TLS work as expected.
11. As the operator, I want the default regional Lightsail SSH key to work unless I override the key pair name, so that I can SSH like the reference project when needed.
12. As the operator, I want DNS configurable in manual mode, so that any DNS provider (including Cloudflare DNS-only) can point an A record at the static IP.
13. As the operator, I want an optional Route 53 mode with a hosted zone ID, so that the A record can be managed by CDK when the domain lives in Route 53.
14. As the operator, I want DNS mode to be explicit and validated, so that misconfiguration fails at synthesis instead of deploy.
15. As the operator, I want a private Lightsail bucket in the `BazookLightsail` stack with declarative `ResourcesReceivingAccess` from the instance, so that the instance can read secrets and write backups without AWS access keys and the bucket survives stack deletion.
16. As the operator, I want bootstrap to fetch or generate a secrets file in the retained bucket, so that `OPENCODE_PASSWORD` is generated once and survives stack deletion and redeployment.
17. As the operator, I want no secrets embedded in the CDK template or user data, so that stack metadata and instance metadata do not leak credentials.
18. As the operator, I want the bootstrap to be idempotent across restarts, so that rebooting an instance does not rotate secrets or recreate configuration unexpectedly.
19. As the operator, I want Lightsail's POSIX-sh user-data wrapper handled explicitly, so that the bash bootstrap runs correctly on Ubuntu.
20. As the operator, I want OpenCode installed for the `ubuntu` user from the official installer at a pinned version, so that `opencode upgrade` can detect the curl installation method later.
21. As the operator, I want a baseline toolchain installed (git, curl, unzip, build tools, Python 3, jq, ripgrep, GitHub CLI, Docker Engine with Compose, Node 24, pnpm 11), so that common repositories can be cloned, built, tested, and run without manual preparation.
22. As the operator, I want no tmux installed by default, so that the image stays aligned with my chosen toolchain baseline.
23. As the operator, I want a persistent workspace directory on the instance, so that cloned repositories survive service restarts and reboots.
24. As the operator, I want no repositories or GitHub credentials preconfigured, so that I can add deploy keys or PATs deliberately after deployment.
25. As the operator, I want OpenCode's managed background service configured for loopback port 49374 with the password from the secrets file, so that `opencode pair` works as OpenCode recommends.
26. As the operator, I want systemd to supervise the managed service process in the foreground, so that a crashed server restarts automatically.
27. As the operator, I want a secrets-fetch systemd unit to run before the OpenCode service, so that service configuration uses fetched secrets on boot.
28. As the operator, I want provider credentials added after deployment through web/TUI authentication or environment/secrets, so that no provider keys are required at first boot.
29. As a web user, I want to open `https://<hostname>` and sign in with the server password, so that I can use OpenCode without running `opencode pair`.
30. As a web or mobile user, I want to run `opencode pair --url https://<hostname>` over browser SSH and open or scan the generated link, so that I receive a one-time signed-in session.
31. As a user, I want pairing links to expire after a few minutes and be single-use, so that leaked links are short-lived.
32. As a user, I want paired sessions to be revoked when I change the server password, so that I can invalidate devices.
33. As a TUI user, I want to connect with `OPENCODE_PASSWORD=... opencode --server https://<hostname>`, so that sessions, tools, and shell commands execute on the Lightsail instance.
34. As a TUI user, I want a version mismatch warning rather than a forced disconnect, so that a slightly different local client still works.
35. As the operator, I want the bootstrap OpenCode version pinned through context, so that instance replacement reproduces the same server version.
36. As the operator, I want an update script that runs `opencode upgrade` as the `ubuntu` user, health-checks the server, and restarts the systemd unit, so that server updates are repeatable.
37. As the operator, I want to be able to update manually over browser SSH, so that I am not locked into the script.
38. As the operator, I want a health endpoint check on `/api/info` with Basic auth, so that I can verify the server is ready after boot or update.
39. As the operator, I want bootstrap and service logs in predictable locations, so that failed first boots can be diagnosed.
40. As the operator, I want a swap file enabled on the instance, so that memory spikes during builds are less likely to kill processes.
41. As the operator, I want daily Lightsail AutoSnapshots retained for seven days for same-instance recovery, while understanding they are deleted with the instance and are not durable across stack deletion.
42. As the operator, I want a nightly SQLite-consistent backup of OpenCode state and configuration synced to the bucket, so that I can restore sessions and settings independently of a full snapshot.
43. As the operator, I want backup retention to be configurable, so that bucket storage and recovery window match my preferences.
44. As the operator, I want a documented restore procedure for both snapshots and state backups, so that recovery does not require guesswork.
45. As the operator, I want teardown to remove the instance, static IP, DNS record, and AutoSnapshots while the retained bucket remains intact, so that secrets and backups are not destroyed accidentally.
46. As the operator, I want one-click fresh deployment with declarative bucket access, a documented CDK import path for an existing bucket, and a documented optional manual grant path for instance replacement, so that new users deploy cleanly and existing buckets can be adopted without bucket-name collisions.
47. As the operator, I want synthesis tests to catch broken ports, missing outputs, wrong DNS mode behavior, and unresolved template placeholders, so that regressions are caught before deploy.
48. As the operator, I want the repo to remain free of scheduler timers, OpenTunnel, VPN, and Docker infrastructure for running OpenCode or Caddy, so that the first version stays focused.

## Implementation Decisions

### Modules and responsibilities

- **Configuration module**: parses CDK context into a typed validated configuration object. It owns defaults, validation, and environment selection. The deployment account comes from `CDK_DEFAULT_ACCOUNT`. The deployment region comes from `CDK_DEFAULT_REGION` and defaults to `eu-west-2`. Existing project/environment constants remain the source of the shared domain default.
- **Stack module**: creates the single `BazookLightsail` stack containing the Lightsail instance, static IP, private retained bucket with declarative `ResourcesReceivingAccess`, optional Route 53 record, outputs, and auto-snapshot add-on.
- **User-data renderer**: pure function that reads static bootstrap assets, substitutes configuration placeholders, validates that no placeholder remains, and returns the cloud-init script. Secrets never enter this renderer from CDK context.
- **Bootstrap assets**: static shell/config files for the instance: POSIX-sh wrapper, bash bootstrap, secrets fetch service, OpenCode systemd unit, Caddyfile, backup sync script/cron, and update script.
- **Stack entrypoint**: instantiates the production `BazookLightsail` stack with the repository's production environment config; `pnpm deploy` deploys it for fresh installs. Existing retained or prior buckets are imported with the CDK import path before deploy, with a follow-up deploy and drift check. Restore remains manually documented over SSH.

### Configuration decisions

CDK context keys and defaults:

- `hostname`: public FQDN; default `opencode.example.com`; validated as an FQDN without scheme.
- `instanceName`: resource name prefix; default based on project name.
- `bundleId`: default `medium_3_0`; configurable.
- `blueprintId`: default `ubuntu_24_04`; configurable.
- `opencodeVersion`: pinned bootstrap version; default current release at planning time (`2.6.4`), validated as a non-empty version string.
- `dnsMode`: `manual` (default) or `route53`; unknown values fail synthesis.
- `hostedZoneId`: required only when `dnsMode=route53`.
- `recordName`: optional Route 53 record name; defaults to `hostname`.
- `bucketName`: optional override; default is `bazook-<account>`, independent of `instanceName`, and must match an imported existing bucket if one is adopted.
- `backupRetentionDays`: integer with a sensible default (30).
- `keyPairName`: optional override; omitted uses the regional Lightsail default key.
- `instanceName`, `bundleId`, and `blueprintId` are the only inputs that force instance replacement; DNS and firewall changes should not require replacement where AWS supports in-place updates.

### Networking and access

- Instance firewall rules are explicitly listed because specifying ports replaces Lightsail defaults. Open TCP 22, 80, and 443 to both IPv4 and IPv6 as chosen.
- OpenCode listens on `127.0.0.1:49374` (managed service default port) only. Caddy binds 80/443 and proxies to loopback, including WebSocket/SSE traffic.
- Caddy config uses the configured hostname with automatic Let's Encrypt HTTP-01. HTTP redirects to HTTPS. No Caddy authentication layer; OpenCode owns auth.
- Manual DNS mode creates no DNS resources. Route 53 mode creates an A record pointing the configured record name at the static IP.
- Stack outputs include public IP, hostname, OpenCode URL, bucket name, instance name, and SSH command.

### OpenCode runtime and pairing

- OpenCode is installed for the `ubuntu` user with the official installer pinned to `opencodeVersion`, giving a user-owned binary under the user's home directory so `opencode upgrade` detects the curl method.
- The managed service configuration is initialized during bootstrap from the bucket secrets: hostname loopback, port 49374, password from `OPENCODE_PASSWORD`, and environment inherited from the systemd environment file for provider credentials.
- Systemd runs the managed service process in foreground service mode as `ubuntu`, with automatic restart and an environment file supplied by the secrets-fetch step. The unit is the supervisor; operators use `systemctl` for service lifecycle, while `opencode pair --url https://<hostname>` uses the registered service to mint pairing links.
- OpenCode's managed mode is an internal contract. The spec treats its configuration location, registration, and startup mode as compatibility-sensitive and requires tests/docs to flag behavior changes on upgrades.
- Web login supports both password and pairing links. TUI connects with explicit server URL plus `OPENCODE_PASSWORD`; no pairing is needed for TUI.
- Provider credentials are not present in the CDK context or user data. Bootstrap creates/fetches `secrets.env`; provider keys can later be added to the secrets file/environment or via OpenCode authentication flows stored in the server's SQLite state.
- Workspace is a persistent directory under the `ubuntu` home directory. No GitHub key or pre-cloned repository is created at bootstrap.

### Bootstrap and operations

- User data uses a POSIX-sh wrapper that writes the bash bootstrap to a file and executes it with bash, avoiding Lightsail's shell interpretation trap.
- Bootstrap runs as root, logs to a dedicated file, installs host packages, Caddy from its official package source, Node 24 and pnpm 11, enables swap, prepares directories/permissions, writes systemd units and Caddy config, then enables the secrets-fetch and OpenCode units.
- The bucket declares `ResourcesReceivingAccess: [instance.instanceName]`, depends on the instance, and is created in the same stack with `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`. A fresh deploy applies the access declaration declaratively. The bucket is private with explicit `AccessRules`, bundle `small_1_0`, and default name `bazook-<account>` independent of `instanceName`.
- Secrets fetch is a oneshot unit that retries until the bucket is reachable and retries access-denied errors while bucket access propagates, downloads `secrets.env` if present, or generates `OPENCODE_PASSWORD` and uploads it if absent, with restrictive permissions. It never overwrites an existing secrets file.
- Importing an existing retained or prior bucket uses `pnpm cdk deploy --import-existing-resources --profile <profile>` (`pnpm cdk import` only when the stack already exists). Import does not validate property values, so follow with a deploy and drift check. Changing `bundleId` or `blueprintId` replaces the instance; a same-name replacement likely does not re-apply bucket access automatically, so the operator grants access promptly with `aws lightsail set-resource-access-for-bucket --bucket-name <BucketName> --resource-name <InstanceName> --access allow --region <region>` while bootstrap retries. The bucket retains secrets and OpenCode database/config backups; Workspace and AutoSnapshots do not survive replacement, and OpenCode state restore is manual over SSH from bucket backups.
- Nightly backup creates a consistent SQLite copy of the OpenCode DB plus config snapshot into a local backup directory, syncs it to the bucket with optional dry-run, verifies fresh uploads, and prunes objects older than `backupRetentionDays` without deleting the newest valid artifact set or `secrets.env`.
- Lightsail AutoSnapshot add-on runs daily and retains Lightsail's default snapshot window.
- Update script validates arguments, runs `opencode upgrade` as `ubuntu`, waits for the server to become healthy on `/api/info`, restarts the systemd OpenCode unit, and reports failure without leaving the operator guessing. Manual browser-SSH update uses the same upgrade command plus `systemctl restart`.
- Health checks call `/api/info` with Basic auth using the server password and expect 200.
- Teardown runs `pnpm destroy`, removing the instance, static IP, DNS, and AutoSnapshots while the retained bucket stays behind with `secrets.env` and backups. Redeploying with that bucket requires importing it into the stack first. Docs cover fresh one-click deploy, CDK import for an existing bucket, optional manual instance-replacement access grant, manual restore, redeploy with a new static IP, and explicit manual bucket deletion after stack destruction.

### Cost and sizing

- Default cost is one `medium_3_0` instance plus one small `small_1_0` Lightsail bucket in the same stack; static IP attached and Lightsail snapshots are free in this configuration. Bundle and bucket settings are documented as cost levers.

## Testing Decisions

- Tests should assert observable infrastructure contracts (synthesized template resources/properties, rendered bootstrap content, validation outcomes), not internal helper implementation details.
- **Configuration seam**: test defaults, context overrides, invalid hostname, invalid DNS mode, required hosted zone ID for Route 53, numeric validation for backup retention, and kind validation for version/ports.
- **User-data renderer seam**: test that the rendered script contains the POSIX-sh wrapper, substituted config values, required asset files and units, no leftover placeholder tokens, and no secret values. Test asset changes are deterministic.
- **Stack synthesis seam**: using CDK template assertions, verify the single stack creates one Lightsail instance with expected bundle/blueprint/user-data, auto-snapshot add-on, explicit IPv4/IPv6 ports, static IP dependency and attachment; one private retained bucket with stable name, bundle `small_1_0`, `AccessRules`, `ResourcesReceivingAccess` containing the instance name, `DeletionPolicy` and `UpdateReplacePolicy` set to retain, and a dependency on the instance; configured outputs including `BucketName`; no secrets in user data; and a Route 53 record created only in Route 53 mode. Manual mode must not create DNS resources.
- **Asset behavior seam**: at minimum validate shell scripts with syntax checks and assert critical text/properties in the rendered assets (secrets fetch/upload branches, backup sync flags, update health/restart ordering, Caddy proxy target, systemd unit user/exec/restart/env). Real AWS deployment testing is manual acceptance testing rather than unit tests.
- Prior art: the repository already uses Vitest with Node environment and TypeScript; the reference project uses Vitest + CDK assertions for config, stack template, and user-data rendering.

## Out of Scope

- Scheduler plugin or overnight/cron OpenCode agent jobs.
- OpenTunnel / `opencode pair --remote` remote access.
- WireGuard, Tailscale, or other private VPN overlay.
- Docker or container-image packaging for OpenCode or Caddy. Docker Engine is installed only as a development tool.
- Staging environment, multi-instance/HA, load balancer, or autoscaling.
- Custom-patched OpenCode builds or my own package registry.
- GitHub repository pre-cloning or automated GitHub credential provisioning.
- CI/CD workflows and automated deployment pipelines.
- Monitoring dashboards or alarms beyond logs, snapshots, and health checks.
- Automatic Cloudflare/DNS provider API integration outside manual records and optional Route 53.
- Managing Route 53 hosted zones (only the A record is optional).

## Further Notes

- `opencode serve --service` is an internal managed-service mode. It is chosen so the real `opencode pair --url https://<hostname>` flow works and matches OpenCode's recommended pairing path. The trade-off is that OpenCode's own service commands (`service set/stop`) can interact with the systemd unit's process; operators should prefer `systemctl` for lifecycle and use service config commands deliberately.
- The managed service password comes from the secrets file and is written into OpenCode's service configuration. `OPENCODE_PASSWORD` in the environment is not what `serve --service` uses; bootstrap must initialize the managed service password from the fetched secret.
- `opencode pair --url` runs on the server over browser SSH and prints one-time links/QR codes pointing at the public HTTPS hostname. Links are single-use and expire in minutes; changing the server password revokes paired sessions.
- TUI updates update the local client binary; the remote server binary updates through the on-instance update script or manual `opencode upgrade` plus service restart.
- DNS manual mode works with any provider; for Cloudflare, the record must be DNS-only (grey cloud) so Caddy can complete HTTP-01 on port 80.
- First-boot bootstrap is one-time user data. Changing user data after deployment does not rerun it; updates use the update script or instance replacement with the same version/config.
- Validation seams assumed for tests: configuration parsing, rendered user-data content, and synthesized stack template. If a different seam or process is preferred, adjust before implementation.

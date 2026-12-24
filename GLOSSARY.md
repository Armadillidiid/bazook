# Glossary

## Instance

The single Lightsail server that hosts this deployment. There is one Instance per environment.

## Backup bucket

A private Lightsail bucket in the `OpenCodeLightsail` stack that stores `secrets.env`, database backups, and config archives. It is retained when the stack is deleted. Deploying with an existing bucket requires importing it into the stack; replacing the Instance requires re-granting bucket access manually.

## OpenCode server

The long-running OpenCode process on the Instance. It owns sessions, configuration, provider credentials, and tool execution.

## Workspace

The persistent directory on the Instance where repositories are cloned and agents run. Its canonical backup is the upstream git remotes; The stack does not back up the Workspace.

## Client

A local TUI or web browser connecting to the OpenCode server. Clients do not own sessions; the OpenCode server does.

## Provider credential

An API key or OAuth token used by the OpenCode server to call a model provider.

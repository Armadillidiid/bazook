# Glossary

## Instance

The single Lightsail server that hosts this deployment. There is one Instance per environment.

## OpenCode server

The long-running OpenCode process on the Instance. It owns sessions, configuration, provider credentials, and tool execution.

## Workspace

The persistent directory on the Instance where repositories are cloned and agents run. Its canonical backup is the upstream git remotes.

## Client

A local TUI or web browser connecting to the OpenCode server. Clients do not own sessions; the OpenCode server does.

## Provider credential

An API key or OAuth token used by the OpenCode server to call a model provider.

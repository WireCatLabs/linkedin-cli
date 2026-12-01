# lnkd: lnkd CLI for AI agents

A new WireCat CLI, started from cli-template. One tool for you and for Claude Code, Codex or any agent that speaks MCP.

<p align="center">
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/index.md">Docs</a> ·
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/installation.md">Install</a> ·
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/usage.md">Usage</a>
</p>

- **Commands made for the job.** `lnkd commands` lists them, each with its own help and `--json`.
- **Your agent gets the same commands as tools.** An MCP server and an agent skill come with it, no second codebase.
- **You decide what it may change.** Each profile allows, asks or denies each command, and a delete needs a key of
  its own.

## What you get

Ask your agent about lnkd. It finds the right command with `lnkd commands --json`, runs it, and answers
from the result. A command it may not run stops with a clear refusal before anything reaches lnkd.

## Why lnkd

- The token stays in the system keyring, and every command names the profile it uses.
- `--dry-run` shows what a write would send, and sends nothing.

## Quick start

```sh
pnpm install
pnpm build
node dist/bin/lnkd.js doctor
```

Once it is on npm: `npm install -g @wirecat/linkedin-cli`, then `lnkd doctor`. Every command that uses an account
starts with a profile, a name you choose: `lnkd personal config show`.

Sign in once with `lnkd personal session start`. It asks for the token and keeps it in the keyring.

## Use it with your agent

```sh
lnkd personal mcp add claude-code
lnkd skill install
```

`lnkd personal mcp check` shows the tools your agent gets. `mcp add` refuses a profile whose tools may write
until you review its permissions and pass `--allow-writes`. `lnkd personal mcp config` prints the setup for
any other MCP client.

## What it can do

[docs/commands.md](docs/commands.md) lists every command, and `--help` after any of them shows its flags.

## Settings and permissions

`lnkd personal config show` prints the profile's settings. See [docs/configuration.md](docs/configuration.md).

## Security

See [docs/security.md](docs/security.md), and [SECURITY.md](SECURITY.md) to report a problem.

## When something goes wrong

Run `lnkd doctor` and see [docs/troubleshooting.md](docs/troubleshooting.md). Report a bug on
[GitHub](https://github.com/WireCatLabs/linkedin-cli/issues).

## Development

Started from [cli-template](https://github.com/WireCatLabs/cli-template). Its design is in
[docs/dev/DESIGN.md](docs/dev/DESIGN.md), and the working rules are in [AGENTS.md](AGENTS.md). Published as
[@wirecat/linkedin-cli](https://www.npmjs.com/package/@wirecat/linkedin-cli).

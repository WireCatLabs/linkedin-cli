# lnkd: your own LinkedIn data for AI agents

`lnkd` reads your own LinkedIn data (messages, connections, invitations and profile) through LinkedIn's official
Member Data Portability API, the one LinkedIn opened for the EU's Digital Markets Act. You and your agent (Claude
Code, Codex or any agent that speaks MCP) read it with the same commands.

<p align="center">
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/index.md">Docs</a> ·
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/installation.md">Install</a> ·
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/usage.md">Usage</a>
</p>

- **Only for members in the EEA and Switzerland.** LinkedIn gives this API only to members located in the European
  Economic Area or Switzerland. Elsewhere, download your archive from LinkedIn's settings instead.
- **Your own app and your own token.** Each user creates a LinkedIn developer app (about five minutes, no review) and
  pastes its token. WireCat has no LinkedIn app of its own, and no token is ever shared.
- **Read-only.** It never writes to LinkedIn: no messages, no invitations, no profile changes.
- **Official API only.** No browser session, no scraping, no LinkedIn web-app internals.

This version signs in, reads LinkedIn's API with `api`, and copies your data into the local WireCat store with
`sync`. Read commands and MCP tools over that copy come in the next version.

## What it never does

- It never sends, accepts or deletes anything on LinkedIn.
- It never opens LinkedIn in a browser, reads its cookies or calls the API LinkedIn's own web app uses.
- It never takes the token as an argument, prints it or writes it into a log or a run record.
- It never looks up other people's profiles: it reads only the data LinkedIn holds for the token's own member.

## Quick start

```sh
pnpm install
pnpm build
node dist/bin/lnkd.js doctor
```

Once it is on npm: `npm install -g @wirecat/linkedin-cli`, then `lnkd doctor`. Every command that uses an account
starts with a profile, a name you choose: `lnkd me config show`.

Sign in once with `lnkd me session start`. It shows the setup steps, asks for the token, checks it with LinkedIn
and keeps it in the keyring:

1. On the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps/new), create an app with the page
   **Member Data Portability (Member) Default Company**.
2. In its **Products** tab, request **Member Data Portability API (Member)**.
3. In the [OAuth Token Generator](https://www.linkedin.com/developers/tools/oauth/token-generator), pick the app and
   the scope **r_dma_portability_self_serve**, and copy the token.

LinkedIn gives no refresh token. When the token expires, `lnkd` says so and names these steps again.

**A new app's data can take hours.** Right after you create the app and consent, LinkedIn already confirms the token
but refuses the data itself ([how long](docs/troubleshooting.md)). `sync` then says that LinkedIn has not enabled
the data yet: run it again a few hours later. You do not need a new token.

In CI, set `LNKD_TOKEN` instead. It wins over the keyring, serves every profile, and `session end` does not clear it.

```sh
lnkd me sync
lnkd me status
lnkd me api member-snapshot-data --domain PROFILE
```

`sync` reads LinkedIn's whole snapshot of your data, page by page, and writes its messages, connections,
invitations and profile into the shared WireCat store on this computer, where `wcat search` finds them. Every other
table of the snapshot (skills, logins, likes and the rest) is kept as a searchable document. A run that nears its
deadline stops, keeps the pages it read and says so; run it again and it goes on from there (`--rescan` starts
over). The pages wait in the store until the last one is in, then become records and are removed; the same snapshot
twice changes nothing. LinkedIn does not say how soon a new message reaches the snapshot. Something you delete on
LinkedIn stays in the store for now: a later sync adds and updates, but does not yet mark what the snapshot no longer
has as deleted. `status` shows how far the sync is and the last whole sync, without calling LinkedIn. To delete the copy, run `lnkd me account remove --delete-data` (see
[docs/security.md](docs/security.md)).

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

Started from [cli-template](https://github.com/WireCatLabs/cli-template). Tests run against a strict fake of
LinkedIn's three reads, never LinkedIn itself. Its design is in
[docs/dev/DESIGN.md](docs/dev/DESIGN.md), and the working rules are in [AGENTS.md](AGENTS.md). Published as
[@wirecat/linkedin-cli](https://www.npmjs.com/package/@wirecat/linkedin-cli).

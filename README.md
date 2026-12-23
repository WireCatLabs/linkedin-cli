<p align="center">
  <img src="https://raw.githubusercontent.com/WireCatLabs/linkedin-cli/main/docs/images/social-preview.png" alt="LinkedIn CLI for AI agents" width="100%">
</p>

# lnkd: LinkedIn CLI and MCP server for AI agents

<p align="center">
  Find a LinkedIn conversation without opening LinkedIn. Ask Claude Code, Codex or any AI agent, and it answers from a
  copy of your own messages, connections, invitations and profile on your computer.
</p>

<p align="center">
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/index.md">Docs</a> ·
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/installation.md">Install</a> ·
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/usage.md">Usage</a> ·
  <a href="https://discord.gg/DebENqbRrJ">Discord</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@wirecat/linkedin-cli"><img src="https://img.shields.io/npm/v/@wirecat/linkedin-cli" alt="npm"></a>
  <a href="https://github.com/WireCatLabs/linkedin-cli/actions/workflows/main.yml"><img src="https://github.com/WireCatLabs/linkedin-cli/actions/workflows/main.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/WireCatLabs/linkedin-cli/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache 2.0"></a>
</p>

**Beta.** LinkedIn support is new. Reading and syncing your data, text posts and video posts are tried on a real
account. Link and photo posts follow LinkedIn's docs and are not tried yet. Command names, settings and what a sync
copies may still change.

- **Your LinkedIn inbox where your agent can read it.** `sync` copies your messages, connections, invitations and
  profile to your computer, and WireCat's search finds them next to your mail and chats.
- **The official API, with your own app.** No browser session and no scraping. You create a LinkedIn app
  for yourself and paste its token. WireCat has no LinkedIn app of its own and never sees your token.
- **It changes nothing on LinkedIn unless you post.** It never sends a message, accepts an invitation or changes
  your profile. With a second profile it publishes a post you wrote, and only after you say yes.

**Only for members in the EEA and Switzerland.** LinkedIn opened this API for the EU's Digital Markets Act and gives
it only to members located in the European Economic Area or Switzerland. Elsewhere, download your archive from
LinkedIn's settings instead.

## What you get

- **Find an old LinkedIn conversation.** Ask your agent in your own words. It searches the copy on your computer,
  with no request to LinkedIn.
- **Know who someone is before a call.** Their messages, the invitation they sent and the date you connected are in
  the same copy.
- **Your LinkedIn beside the rest of your work.** The same local store holds what the other WireCat tools copy, so
  one search covers LinkedIn, your mail and your chats.

```text
You:    What did Alice Example from Acme write to me on LinkedIn about the pilot?
Agent:  (runs wcat search all 'Alice Example pilot')
        Alice wrote on 14 November: "We can start the pilot in January if the budget is approved."
        You answered that you would send the proposal by the end of the month.
```

*Invented data, illustrative output.*

## Why lnkd

- **Your data stays on your computer.** `lnkd` reads from `api.linkedin.com` and sends a post's photo or video only
  to `www.linkedin.com`. The copy is in the WireCat store on this computer.
- **The whole snapshot, not only the inbox.** Messages, connections, invitations and the profile become records.
  Every other table LinkedIn gives (skills, logins, likes and the rest) is kept as a searchable document.
- **The token stays in your system keyring.** It is never taken as an argument, never printed and never written into
  a log or a run record.
- **Safe to give to an agent.** Over MCP an agent gets every command but `posts create` and `posts delete`, so it
  never posts or deletes a post. The profile's permissions decide the rest.
- **Free and open source.** Apache 2.0.

## Quick start

```sh
pnpm add -g @wirecat/linkedin-cli   # or: npm install -g @wirecat/linkedin-cli
lnkd skill install               # the agent skill, for Claude Code, Codex, Gemini CLI and OpenClaw
lnkd personal session start      # shows the setup steps, asks for the token and checks it
lnkd personal sync               # copies your LinkedIn snapshot into the local store
lnkd personal status             # how far the copy is, without calling LinkedIn
lnkd personal chats list         # your conversations, from the copy on this computer
```

`personal` is a profile, a name you choose for one LinkedIn account. It is the first word of every command that uses
an account, and none is ever assumed. You need Node.js 22.16 or a later 22.x, or Node.js 24 or later. `lnkd doctor` needs no
network and shows what is set up.

To read the copy, use `lnkd personal chats list`, `lnkd personal messages list <chat>` and
`lnkd personal search messages 'from:anna offer'`. They read only this computer and never call LinkedIn.
[WireCat's search](https://wirecat.dev/en/docs/search) finds the same messages next to your mail and chats:
`wcat search all 'Anna offer'`.

### Get your LinkedIn token

You do this once.

1. On the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps/new), create an app and pick the page
   **Member Data Portability (Member) Default Company**.
2. In the app's **Products** tab, request access to **Member Data Portability API (Member)**.
3. In the [OAuth Token Generator](https://www.linkedin.com/developers/tools/oauth/token-generator), pick the app and
   the scope **r_dma_portability_self_serve**, and copy the token.
4. Run `lnkd personal session start` and paste the token when it asks. It checks the token with LinkedIn and keeps it
   in the keyring.

**Your data can take hours to appear.** Right after you allow access, LinkedIn already accepts the token but does not
give the data yet. Until then `sync` says that LinkedIn has not enabled the data yet. Run it again a few hours later,
with the same token. [Troubleshooting](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/troubleshooting.md)
says how long it took in our test.

LinkedIn gives no refresh token. When the token expires, `lnkd` says so and shows these steps again.

In CI, set `WCLNKD_TOKEN` instead. It wins over the keyring, serves every profile, and `session end` does not clear it.
It is a data portability token: posting needs a profile signed in with `session start`.

## Use it with your agent

Ask in plain words. The agent picks the commands.

> *"Use lnkd. What did Alice write to me about the pilot?"*

- **Claude Code, Codex, Gemini CLI** and other agents with a terminal run `lnkd` themselves. `lnkd skill install`
  teaches them how.
- **Claude Desktop, Cursor** and other MCP apps connect to `lnkd personal mcp serve`.

```sh
lnkd skill install
lnkd personal mcp add claude-code   # or: codex
lnkd personal mcp config            # the entry for any other MCP client
```

`lnkd personal mcp check` shows the tools your agent gets. `mcp add` says that two tools may write, `store recover
run` and `store migrate`, and that `lnkd config set writes off` turns writes off. Both repair or migrate the store on this computer, and neither writes
to LinkedIn.

More: [agents and MCP](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/usage.md#agents)

## What it can do

- **Sign in and out.** `session start`, `session status` and `session end`.
- **Copy your data.** `sync` reads fresh messages from LinkedIn's changelog and LinkedIn's snapshot of your data,
  and `status` shows how far it got.
- **Read your messages.** `chats list`, `chats show`, `messages list <chat>`, `messages show`, `messages context` and
  `search messages <query>` read the copy on this computer, with the same words and filters as the other WireCat
  messenger tools: `from:me`, `-from:me`, `chat:"Anna Example"`, `date:>=7d`.
- **Call the API directly.** `api member-authorizations`, `api member-snapshot-data --domain PROFILE` and
  `api member-change-logs` return LinkedIn's own answers.
- **Remove an account.** `account remove --delete-data` signs out and deletes the profile's copy.
- **Post.** `posts create` publishes a post you wrote, `posts delete` deletes one for good, and `posts list` and
  `posts show` read the copy of what this profile posted. See [Posting](#posting).

[The command reference](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/commands.md) lists every command,
and `--help` after any of them shows its options.

## Posting

LinkedIn does not let the data portability app post, so posting needs a second app and a second profile.

1. On the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps/new), create a second app with a
   LinkedIn Page you administer.
2. In its **Products** tab, add **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**.
3. In the [OAuth Token Generator](https://www.linkedin.com/developers/tools/oauth/token-generator), pick that app and
   the scopes **openid**, **profile** and **w_member_social**, and copy the token. It lasts 60 days.
4. Run `lnkd personal-post session start` and paste it. `lnkd` asks LinkedIn whose token it is and keeps your
   member id beside it.

```sh
lnkd personal-post posts create --text 'Version 2 is out' --visibility connections
lnkd personal-post posts create --text-file post.md --photo chart.png --photo-alt 'Sales by month' --visibility public
lnkd personal-post posts create --text 'Read this' --link https://example.com/notes --title 'Notes' --visibility public
lnkd personal-post posts list
lnkd personal-post posts delete urn:li:share:7001 --allow-delete
```

- `--visibility` is required: `connections` or `public`. Nothing picks it for you.
- `lnkd` shows the post and asks before it publishes. `--yes` answers for you, for the one post you typed. An agent
  or a script that runs `posts create --yes` is outside what `lnkd` is for. `--dry-run` shows what it would do and
  sends nothing.
- A post carries one link, one photo (JPG, GIF or PNG) or one MP4 video from 3 seconds to 30 minutes.
- LinkedIn gives a link card only the title you send, as it does not read the page.
- `#word` becomes a hashtag on LinkedIn. Other special characters, such as brackets, `@` and `*`, show as you typed
  them.
- LinkedIn allows 150 posting requests a day per member. A text post is one request, a photo post three, a video post
  three and one more for every 4 MB. A video post also reads the video's status every 5 seconds until LinkedIn has
  processed it, which took about 10 seconds in our test. Each read may count as one more request. It waits at most
  two minutes and posts nothing if the video is not ready by then. Give a large video a `--timeout` long enough for
  the upload and that wait.
- LinkedIn does not let this token read posts back. `posts list` and `posts show` read the copy on this computer,
  which keeps the whole text of each post you made with `lnkd`.
- When the answer to a post is lost, `lnkd` does not send it again. Look at your feed before you try again.
- `sync` on a posting profile and `posts create` on a data portability profile refuse and say which profile to use.

**Tried on a real account:** a text post and its delete, a photo upload, which sends the token with the photo to
`www.linkedin.com` as LinkedIn's answer asked, and a video post and its delete. The video went up in parts to
`www.linkedin.com` without the token, as LinkedIn's
[Videos API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api) page
describes, and was ready about 10 seconds later. **Not tried yet:** link posts and photo posts.

### Posting and LinkedIn's API terms

`lnkd` posts through LinkedIn's official Share on LinkedIn API, with an app you create and a token you make yourself.
LinkedIn's [API Terms of Use](https://www.linkedin.com/legal/l/api-terms-of-use) say an application must not require
its users to get their own access credentials (section 2.2). `lnkd` has no WireCat LinkedIn app, so you are the
developer of your own app and these terms bind you for it. The terms also forbid using the APIs to automate posting
on LinkedIn (section 3.1, item 26). `lnkd` is built to stay a manual tool. One post per command you type, a question
before it publishes, no scheduling, no loops, no batch posting, and no posting by an agent over MCP. Do not script it
to post for you, and do not let an agent run it with `--yes` from a shell. The terms also ask you not to create
several apps for the same use (section 3.1, item 20). The second app has a different use, posting instead of a copy
of your data. LinkedIn may limit or close an app that breaks its terms.

## How it works

`sync` reads LinkedIn's whole snapshot of your data, page by page, and writes it into the shared WireCat store on this
computer. A run that nears its deadline stops, keeps the pages it read and says so. Run it again and it goes on from
there. The same snapshot twice changes nothing. A new snapshot round starts at most once a day. `--rescan` starts one
now.

LinkedIn's snapshot can lag a day or more behind. So `sync` also reads LinkedIn's changelog, at most once an hour as
LinkedIn asks, and a new message is in the copy within about an hour. A read that ran out of time keeps what it got,
and the next `sync` reads on at once. Such a message stays on its own until the
snapshot brings the same one, and then the snapshot's copy replaces it. The changelog names the sender by an id, not
by name. Until `lnkd` can tie that id to a person, the sender shows as "LinkedIn member #1", "#2" and so on. Each
person keeps their own number, so two people never look like one. After the next snapshot round the real name
replaces the number.

`status` shows how far the sync is, the last whole sync and the fresh messages that wait for the snapshot, without
calling LinkedIn.

Something you delete on LinkedIn goes from the copy too, but only after two whole snapshot rounds in a row agree. A
round counts as whole when it was read to LinkedIn's end in one go, with steady paging and no restart. If a row of
the round before is missing, nothing is deleted in that round, even when new rows came in, because a table LinkedIn
cut short looks the same. The next whole round that still lacks the row deletes it. The sync answer says what was deleted and why a
round deleted nothing. When the store holds back a table that would lose more than half of its rows,
`sync --allow-deletions <count>` lets that many go.

## What it never does

- It never sends a message or accepts an invitation. It publishes or deletes a post only when you run `posts create`
  or `posts delete` and answer yes.
- It never posts on a schedule or for an agent over MCP.
- It never opens LinkedIn in a browser, reads its cookies or calls the API LinkedIn's own web app uses.
- It never takes the token as an argument, prints it or writes it into a log or a run record.
- It never looks up other people's profiles. It reads only the data LinkedIn holds for the token's own member.

## Settings and permissions

`lnkd personal config show` prints the profile's settings, and the profile's permissions decide what an agent may
run. `lnkd personal config set permissions.messages deny` stops every command that reads or fetches your messages:
`chats`, `messages`, `search messages`, `sync`, `api member-snapshot-data` and `api member-change-logs`.
For `chats`, `sync` and the two api reads only `deny` counts. `wcat` reads the same store, so `wcat search all`
still finds messages: set its own permissions too.
More: [settings](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/configuration.md)

## Security

The token is in the system keyring, and the copy is in the WireCat store on this computer. To delete the copy, run
`lnkd personal account remove --delete-data`. To end the token on LinkedIn, remove your app under
[Permitted Services](https://www.linkedin.com/psettings/permitted-services).

More: [security](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/security.md) · Report a vulnerability:
[SECURITY.md](https://github.com/WireCatLabs/linkedin-cli/blob/main/SECURITY.md)

## When something goes wrong

Run `lnkd doctor`. It needs no network and shows every problem it finds.

More: [troubleshooting](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/troubleshooting.md) · Bugs go to
[this repository's issues](https://github.com/WireCatLabs/linkedin-cli/issues).

## Documentation

- [Install](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/installation.md)
- [Usage](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/usage.md)
- [Commands](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/commands.md)
- [Settings](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/configuration.md)
- [Security](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/security.md)
- [Troubleshooting](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/troubleshooting.md)
- [WireCat](https://wirecat.dev)

## Development

```sh
pnpm install && pnpm test
```

Started from [cli-template](https://github.com/WireCatLabs/cli-template). Tests run against strict fakes of
LinkedIn's three reads and of its posting calls, never LinkedIn itself. The design is in
[docs/dev/DESIGN.md](https://github.com/WireCatLabs/linkedin-cli/blob/main/docs/dev/DESIGN.md), and the working rules
are in [AGENTS.md](https://github.com/WireCatLabs/linkedin-cli/blob/main/AGENTS.md). Published as
[@wirecat/linkedin-cli](https://www.npmjs.com/package/@wirecat/linkedin-cli).

## Part of WireCat

`lnkd` is one of the [WireCat](https://wirecat.dev) tools: open-source, local-first command-line tools that give AI
agents your context from messengers, mail, calendars, trackers and documents. Each one works on its own.

## License

[Apache 2.0](https://github.com/WireCatLabs/linkedin-cli/blob/main/LICENSE)

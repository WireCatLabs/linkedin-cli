# Changelog

Notable changes to `@wirecat/linkedin-cli`. One section per version, newest first.

## 0.4.0 — 10.12.2026

### Changed — may break callers

- **An MCP refusal by a permission level keeps its reason** (cli-core 3.20.2). A command refused over MCP by its
  permission level now answers with reason `permission.level` and names the setting, where it answered
  `access.denied` before.

### Fixed

- **cli-core 3.20.9** (from 3.20.0).
  - Contacts never list the owner as a contact of their own.
  - `search all` no longer runs past its deadline or drops a lane on a busy computer, its person lane no longer takes
    a bot, a service account or an organization for the person a question names, and its contacts lookup no longer
    reads every chat for each contact.
  - Fewer "database is locked" waits on a slow disk, and working out people's kinds no longer holds the write lock
    for seconds.
  - A person's past names no longer include an empty one.
  - The shared store moves to version 92: every other WireCat CLI that opens it needs a version that speaks it
    (`<cli> upgrade`).

## 0.3.0 — 09.12.2026

### Changed — may break callers

- **`mcp add` installs a profile whose tools may write without `--allow-writes`.** It says on stderr how many tools
  may write and how to turn writes off (`lnkd config set writes off`). `--allow-writes` is still accepted and does
  nothing. A script that counted on the refusal checks `potential_writes` in the answer instead.

### Fixed

- **`deny messages` now marks the conversation reads unavailable over MCP.** `chats list`, `chats show`, `sync`,
  `api member-snapshot-data` and `api member-change-logs` were listed as available and refused only when called.
  cli-core now refuses them in discovery, over MCP and on the CLI, and lnkd's own check is gone. The refusal names the
  owner's fix: `lnkd <profile> config set permissions.messages allow`. A caller that matched the old refusal text
  sees new words; the error code stays `permission_error`. The same holds for `deny` on `posts.publish` and
  `posts.delete.force`: `posts create` and `posts delete` are refused in discovery and before the run.
- Built on @wirecat/cli-core 3.20.0 (was 3.19.0).

## 0.2.0 — 08.12.2026

### Changed — may break callers

- **Rename `LNKD_*` to `WCLNKD_*`.** From this release lnkd reads only the `WCLNKD_` names (`WCLNKD_PROFILE`,
  `WCLNKD_TOKEN`, `WCLNKD_READ_ONLY`, `WCLNKD_CONFIG_DIR`, `WCLNKD_STATE_DIR`, `WCLNKD_CACHE_DIR`,
  `WCLNKD_NO_UPDATE_CHECK`); the old `LNKD_*` names do nothing. Rename them in your shell profile, scripts, CI, cron
  jobs and systemd units. Restart a running `mcp serve` or `mcp server`.
- **Built on @wirecat/cli-core 3.19.0 and @wirecat/cli-base 3.4.0 (were 3.17.5 and 3.3.2).**

## 0.1.2 — 08.12.2026

### Fixed

- **Built on @wirecat/cli-core 3.17.5 and @wirecat/cli-base 3.3.2 (were 3.14.7 and 3.2.8).** Search by meaning uses
  `embeddinggemma-gpu` by default: the same EmbeddingGemma model through llama.cpp, 3-5x faster where a GPU answers,
  and a store moves to it a part per sync. Every WireCat tool that shares the store must be on this core, or it
  embeds the old vectors again. No console window flashes on Windows when a tool starts a program or a schedule
  runs. `mcp add hermes` adds the profile's MCP server to Hermes Agent.
- **A refused write names the line that allows it.** A permission level, a write switch or the read-only lock now
  refuses with the reason `permission.level`, `permission.ceiling` or `permission.read-only-lock` and the command the
  owner runs, with the real profile. A caller that matched the old refusal text sees new words.

## 0.1.1 — 07.12.2026

### Fixed

- **lnkd names its own MCP port for WireCat Desktop.** The manifest (`lnkd --wcat-describe`) now gives the MCP
  server's port, 8749. Desktop took it from the site's list of tools before, and that list no longer keeps it.

## 0.1.0 — 05.12.2026

### Added

- The first release, in beta, started from `@wirecat/cli-template` 0.41.0. Three command names: `lnkd`,
  `wcat-lnkd` and `wcat-linkedin`. Reading and syncing your data, text posts and video posts are tried on a real
  account. Link posts and photo posts follow LinkedIn's docs and are not tried yet.
- `lnkd <profile> session start|status|end` signs in with an access token from your own LinkedIn app (Member Data
  Portability API (Member), scope `r_dma_portability_self_serve`). LinkedIn offers this API only under the EU Digital
  Markets Act, to members in the EEA and Switzerland, and `session start` says so before the setup steps. It checks
  the token with `memberAuthorizations` and keeps the member's id as the account. `session end` and the security page
  say where to end the token on LinkedIn: remove your app under
  [Permitted Services](https://www.linkedin.com/psettings/permitted-services).
- `lnkd <profile> api member-authorizations|member-snapshot-data|member-change-logs`: LinkedIn's three read-only
  calls, with `api list` and `api show`. `api member-snapshot-data --domain` takes `login`, the lower-case name
  LinkedIn's snapshot uses for the login table. The documented `LOGIN` answers 400.
- `lnkd <profile> sync` copies LinkedIn's whole snapshot of your data into the shared WireCat store as the `linkedin`
  provider: messages, connections, invitations and profile as records, every other table as a document, searchable
  with `wcat search all`. It first checks that the token is the member the profile signed in as.
  - A run stops before its deadline or `--max-pages`, keeps the pages it read and answers `state: "partial"` with
    the same command in `next`. The next run goes on from there, and `--rescan` starts over. The pages become
    records once the last one is in, so the copy never holds half a snapshot. While a round runs, its raw pages wait
    in the profile's own state folder, readable by you only.
  - It reads the snapshot until LinkedIn answers "No data found for this memberId", as LinkedIn's docs say, and not
    only up to `paging.total`. When the two disagree, the records are still imported and the answer says the copy
    may not be whole (`snapshot.unsteady`). A resumed round reads its last page again. When LinkedIn rebuilt its
    snapshot in between, the round starts over in the same run and says `restarted: true`.
  - It reads LinkedIn's Member Changelog first, at most once an hour, so a new message is in the copy within about
    an hour. The snapshot's copy of the same message replaces it later, so one message stays one record. A sender
    the changelog names only by id shows as "LinkedIn member #1", "#2" until a snapshot round names them. A new
    snapshot round starts at most once a day, and `--rescan` starts one now.
  - It deletes from the copy what LinkedIn no longer lists, after two whole snapshot rounds in a row both lack it.
    The answer shows the sweep per table and why a round deleted nothing (`deletions.held`). `--allow-deletions
    <count>` lets a table the store holds back drop that many records.
  - The answer has the same keys in every state (`provider`, `complete`, `round_started_at`, `stopped`, `synced`,
    `receipt`), with the import's whole receipt. It says `complete: false` with issues when the store refused rows.
    The same snapshot twice changes nothing. A very large LinkedIn table is stored cut to the store's size.
- `lnkd <profile> chats list|show`, `messages list|show|context` and `search messages <query>` read the LinkedIn
  messages in the local copy, with the same words and filters as the other WireCat messenger tools (`from:me`,
  `-from:me`, `chat:`, `date:>=7d`). They never call LinkedIn.
- `lnkd <profile> status` shows how far the sync is, in pages, the last whole sync with its rows per table, the
  changelog's last read and the fresh messages that wait for the snapshot, without calling LinkedIn. A profile that
  never synced says "not started".
- `lnkd <profile> account remove` signs the profile out and forgets it. `--delete-data` also deletes its member id
  file and its records in the store, as LinkedIn's terms ask on a member's request.
- `lnkd <profile> posts create` publishes a post on LinkedIn through Share on LinkedIn: text from `--text` or
  `--text-file`, `--visibility connections|public` (required), and one `--link` with `--title`, one `--photo` with
  `--photo-alt`, or one `--video`. It asks before it publishes, and `--dry-run` sends nothing. A video post waits
  until LinkedIn has processed the video, for up to two minutes, and posts nothing when it is not ready
  (`posts.video-processing`, `posts.video-failed`). A post whose answer is lost is `outcome_unknown` and is never sent
  again. A photo or video goes only to `www.linkedin.com`: an upload address on any other host is refused before a
  byte or the token leaves.
- `lnkd <profile> posts delete <post> --allow-delete` deletes a post for good. `posts list` and `posts show` read
  the posts this profile made, with their whole text, from the local copy. `posts search` finds them by the words
  of their title and text, and by meaning once `wcat sync` built their vectors. `--exact` matches the words as
  written, and each hit says how it was found (`found_by`).
- Posting is a second profile with a token of a second LinkedIn app (Share on LinkedIn and OpenID Connect).
  `session start` tells the two tokens apart and keeps the posting token's author as the account. `sync` and `api`
  on a posting profile refuse with `session.posting-only`, `posts create` on a data portability profile with
  `session.not-posting`. Posting commands are never MCP tools, and the skill teaches agents to write the text and
  hand the owner the command. The README states LinkedIn's API terms on posting (sections 2.2 and 3.1).
- A `messages` permission key: `config set permissions.messages deny` stops `chats`, `messages`, `search messages`,
  `sync`, `api member-snapshot-data` and `api member-change-logs`.
- Times show in your computer's time zone, with the offset (`2026-01-15 00:30 +01:00`). `--json` keeps the UTC
  fields and adds a `<field>_local` field beside each, plus `meta.timezone`.
- `lnkd skill show` gives agents the skill: what lnkd reads, where `wcat search all` fits, the profile rule, the
  typical flow and the boundaries. `lnkd --help` lists what you can do, with the line for agents first.
- Error reasons an agent can act on, each naming the command to run with your profile: `session.expired`,
  `session.token-refused`, `session.no-member`, `snapshot.not-enabled`, `snapshot.empty`, `snapshot.incomplete`,
  `snapshot.no-data`, `snapshot.no-owner`, `snapshot.unreadable`, `snapshot.restarting`, `sync.other-member`,
  `sync.no-progress`, `changes.not-enabled`, `changes.unreadable`, `changes.stuck`, `changes.failed` and
  `linkedin.version-refused`.

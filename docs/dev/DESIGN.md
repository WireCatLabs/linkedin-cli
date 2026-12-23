# lnkd — design

The owner's answers to the design interview and the decisions made since. The full plan, with the questions it must
answer, the slices and the gap list, is private (cli-private `plans/2026-12-01-linkedin-cli/plan.md`, beside its
`research.md`).

## What it is

`lnkd` reads one LinkedIn member's own data (messages, connections, invitations, profile and the other tables of
LinkedIn's data export) through LinkedIn's official **Member Data Portability API (Member)**, the API LinkedIn opened
for the EU's Digital Markets Act. It adds to the archive import `wcat` already has: no manual export, no 48-hour wait.

- **EEA and Switzerland only.** LinkedIn lets only members located there consent. `session start` says so before the
  setup steps, and the README says so first.
- **Each user brings their own app and token.** LinkedIn's self-serve product is per app; the third-party product
  needs a company and LinkedIn's review, and its terms forbid sharing access credentials. WireCat ships no LinkedIn
  app. The user creates one on the Developer Portal with the "Member Data Portability (Member) Default Company" page,
  requests the product, and makes a token in the OAuth Token Generator with scope `r_dma_portability_self_serve`.
- **Posts, and no other write.** `posts create|delete` publish and delete the member's own posts through Share on
  LinkedIn, on a second profile with a second app's token (see Posts). Nothing else writes to LinkedIn.
- **What it never does:** no browser session, no cookies, no LinkedIn web-app ("Voyager") API, no scraping, no
  lookups of other members, no message, invitation or profile write. The token is never an argument, never printed,
  never in a log or run record.

## Answers

- **Category:** messenger
- **Kinds:** messages
- **Content languages:** en, ru, es
- **Sign-in:** an API token or key
- **The API:** official API documentation only
- **API description:** none
- **How people filter:** by time, by person, by words in the text
- **Never in the store, a log or the output:** tokens and passwords
- **Untrusted input:** messages from other people, names and titles set by others, links

The member's own posts, which lnkd only publishes, are no kind of cli-core's; `src` runs its `contentPublishContract`.

The data is a person's messages and contacts, read in bulk from a snapshot, never live. The owner chose the
`messenger` category (NEED-3002, answer A), so lnkd takes its command words and its parity list from it. The identity
still says `messenger: false`, as github-cli's does, though the category's rule is `true`: with `true`, cli-core also
offers its bot settings in `config` and its shared messenger skills (follow-ups), which are made for a live messenger
and have nothing to act on in a snapshot copy. The message reads come from cli-core's `importedReadCommands` instead
(see Sync).

## Commands on PATH

Three bins run the same file: `lnkd`, `wcat-linkedin` (the name the owner chose) and `wcat-lnkd` (the name `new`
writes, which WireCat's launcher and `cli-dev lint`'s `wcat-bin-name` rule expect), as github-cli ships its three.

## Reference CLI

github-cli for the wiring: a token through cli-core's `tokenSessionCommand`, an `api` group through cli-core's
`serviceApiCommand`, a strict fake of the service. whatsapp-cli and tg-cli for the words and filters of the message
reads (`chats`, `messages`, `search messages`).

## Content languages

Languages: en, ru, es.

## Further answers

- **The API in three reads** (`src/linkedin/manifest.ts`): `memberAuthorizations` (whose token it is),
  `memberSnapshotData` and `memberChangeLogs` (the last 28 days of changes). `memberSnapshotData` is the full copy,
  one domain's rows per page, with `start` a page index. Past the last page LinkedIn answers 404
  `{"code":"","message":"No data found for this memberId.","status":404}` (owner's live capture, 2026-12-03).
  `--domain` is an enum of LinkedIn's documented domains, corrected by a third party's live findings, so a typo is
  refused before it spends the daily quota. It also takes `login`: the live snapshot named the login table `login`,
  in lower case, while the documented `LOGIN` answers 400, so the enum follows what LinkedIn serves. Every request
  carries
  `Linkedin-Version: 202312`, the only version the snapshot endpoint takes, and `X-Restli-Protocol-Version: 2.0.0`.
- **No API description exists**, so the manifest that cli-core's `serviceApiCommand` reads is written by hand in the
  generator's shape. `api list`, `api show` and one command per read come from cli-core; `POST memberAuthorizations`
  is listed as left out, with why. No `pagination` is declared: the snapshot pages by index and ends with a 404,
  which cli-core's `--all` would misread.
- **The account is the member's URN** (`urn:li:person:…`), from `elements[0].memberComplianceAuthorizationKey.member`
  of `memberAuthorizations`, read by `src/linkedin/member.ts`. A token whose answer names no member is refused
  (`session.no-member`).
- **No refresh exists.** A 401 on any later call is `session.expired`, with the steps to make a new token; never a
  retry loop. A 401 while `session start` checks a token just pasted is `session.token-refused`: it names what to
  check (the token copied whole, its app and scope, a member in the EEA or Switzerland).
- **The fixed `--domain` list is a trade-off.** A domain LinkedIn adds later is refused by
  `api member-snapshot-data --domain` until a new lnkd release. The sync reads without `--domain`, so it is not
  affected. The list exists so that a typo does not spend the member's daily request limit.
- **Refusals name no command below the commands** (WC-ARCH-16). `src/linkedin/`, `src/sync.ts` and `src/changes.ts`
  raise a reason with `check: "session.start"` or a bare `option` such as `title`; `src/commands/words.ts` turns them
  into ``run `lnkd <profile> session start` again`` and `--title`, for sync, the `api` group, `session` and the
  publisher cli-core's posts commands call. The `api` group's failure hook has no profile, so it says `<profile>`.
  `src/sign-in.ts` still names `session start`: only the command layer and `src/context.ts` call it, so it counts
  as the command layer.
- **The store is tracked** (WC-LIFE-3). `sync`, `status` and the posts commands hand the store to the run's `track`,
  so a timeout or a signal closes it; `src/commands/tracked.ts` makes the command's close and the runner's close one
  call, as SQLite refuses a second. The posts commands also track an abort of the wait for a video.
- **Pace:** 30 requests a minute, burst 3 (`PACE` in `src/context.ts`). LinkedIn publishes no number, only daily
  limits per app and member
  ([rate limits](https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits)).

## Known differences from github-cli

- **The verify is not `manifestVerify`.** cli-core's `manifestVerify` (still in 3.14.2, `ManifestVerifyOptions`) takes
  no failure hook, so it would map every refusal its own way and lose `session.token-refused`, `session.no-member` and
  `session.expired`; it also sends no extra headers, and every DMA read asks for `Linkedin-Version`. For
  `memberSnapshotData` the
  [docs describe](https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-snapshot-api)
  a 426 `NONEXISTENT_VERSION` for any version but 202312; what `memberAuthorizations` and `memberChangeLogs` answer
  without it is unknown: the live capture always sent it. `src/commands/session.ts` sends the same read through
  `serviceApiCall`, which takes both. The plan's gap G8 leaves `manifestVerify` as it is until a planned cli-core minor
  can give it a `headers` option and a failure hook; lnkd moves to it once it has both.
- **No generated files.** No `spec/`, `scripts/generate.ts` or `src/generated/`: the manifest is hand-written, and
  the `api` group gets no schemas.
- **The fake is hand-written** (`src/testing/fake-linkedin.ts`), not `fakeApi` from a spec. Its paging, its one
  domain per page, its 404 and its "not enabled" 401 follow the owner's live capture; the 400, the expired-token
  401 and the 429 bodies, which the capture did not see, follow LinkedIn's usual error shape and are marked assumed.

## Known differences from whatsapp-cli and tg-cli

The messenger category's parity list comes from these two, and lnkd has only the part an imported copy can serve. The
private plan's command tree (§4) and its gap G3 set this; G3 was written when cli-core had no read commands for
imported messages, and `importedReadCommands` has since filled it.

- **No live connection.** No `watch`, `serve`, `server`, `inbox` or `review`, and no `messages sync` per chat: one
  `sync` copies the changelog (at most once an hour) and the snapshot (a new round at most once a day). A message is
  as fresh as the last changelog read.
- **No writes to messages or chats.** No `messages send|edit|delete|forward|pin`, no `reactions`, `polls`, `chats
  mark-read|create|join|leave|mute|archive`, no `contacts add|block|rename`. LinkedIn's data portability API reads only,
  and lnkd writes nothing to LinkedIn but posts.
- **Reads come from cli-core.** `chats list|show`, `messages list|show|context` and `search messages` are cli-core's
  `importedReadCommands` over the store, with the same words and filters. `messages download`, `transcribe`,
  `evidence` and `links`, `chats members|documents`, `contacts` and `conversations` are not mounted.
- **`messenger: false`** in the identity, though the category's rule is `true` (see Answers).
- **Senders by URN.** A fresh message's sender may be "LinkedIn member #n" until a snapshot ties the URN to a profile
  page (see Sync); a live messenger always knows its sender.

## Sync

- **The member first.** `sync` checks `memberAuthorizations` first: its member must be the one `session start`
  recorded for the profile (`state/accounts/<profile>.json`), else `sync.other-member`; a profile with none is
  `session.missing`. It never adopts the member a token names.
- **A round in steps, imported once.** `sync` is a resumable sync (WC-LIFE-12 to WC-LIFE-16): `cooperative` and
  `partial`, a request budget from `runBudgetOf` (`--max-pages` lowers it; lnkd's pace of 30 a minute matches the
  default `requestMs` of 2 s). It reads `memberSnapshotData` without `domain`, `start=0,1,2…`, one page per budget
  unit, through the paced, retrying fetch the `api` group uses, until LinkedIn answers "No data found for this
  memberId", which its [docs](https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-snapshot-api)
  name as the end. `paging.total` only shows progress: the same docs say it "may not fully reflect the total number
  of pages to be retrieved as some data is retrieved through offline systems" (it matched, 46 of 46, in the owner's
  capture). Each page is staged as it arrives in `state/checkpoints/<profile>/sync-pages/<n>.json` (0600, folder
  0700), then the checkpoint (`saveCheckpoint`, `sync.json` in the same folder) moves past it, so a stop loses
  nothing and the next run reads on from there; `--rescan` drops the round. When the end is reached, cli-core's
  `linkedinSnapshotFiles` turns them into the archive's files and `ingestLinkedin` imports them in one batch under
  the `linkedin` provider, so the archive import and the API share one mapper; the staged pages are then removed.
- **Staged pages stay out of wirecat.db.** cli-core's ARCHITECTURE.md says a CLI's own bookkeeping never enters the
  shared store. The checkpoint folder is per profile, holds the round's position and its pages in one place, and is
  what cli-core's `account remove` deletes in both modes. The checkpoint records the member: a round of another
  member (the profile signed in again as someone else) is dropped at the next sync. Versions before this one staged
  pages in `sync_cursors` (`snapshot-page:<n>`, counted by `snapshot-pages`); a sync deletes those rows for its member.
- **A resumed round checks that the snapshot did not move.** It reads its last staged page again and compares it
  with the staged copy. New rows move LinkedIn's pages along, so a round read across that change would keep one row
  twice and miss another. Any difference drops the round and starts it over from page 0 in the same run, and the
  answer says `restarted: true`. The check rides on the first page's budget, so `--max-pages 1` still moves on.
  Rows are compared with their keys sorted, so only a change in what LinkedIn holds counts. The checkpoint counts
  restarts since a round last finished; from the second a partial answer adds `snapshot.restarting`, which says to
  run one long sync.
- **Why not import page by page.** Tried on 2026-12-03 with the converter of cli-core 3.11.0: it finds the owner
  from PROFILE and INVITATIONS beside INBOX (pages 15, 26 and 28–30 of the capture), so page by page the owner's
  own messages became incoming and the owner a person; a table over two pages (ENDORSEMENTS, RECOMMENDATIONS in the
  capture) kept only its last page's rows; an identical row on a later page took the first row's id instead of
  `:1`; and every sync updated the people INBOX names, then CONNECTIONS restored them. No message waited on a person
  of a later page: the converter makes the person from the message itself. The whole-round import of the capture's
  sizes (about 4,900 records) took 3.5 s the first time and 0.6 s again on this machine.
- **The round's guards.** A 404 at `start=0` is refused (`snapshot.empty`), never taken as an empty copy
  (RISK-2350); a 404 without LinkedIn's "No data found" fails the run and the next one reads that page again; a 200
  with no domain is `snapshot.incomplete`, never the end; a round past 400 pages is `snapshot.incomplete`; pages
  with no rows at all are `snapshot.empty`. LinkedIn's end is taken even when it comes before `total`, and a page
  whose `total` differs from the first page's does not stop the round: the docs give no rule for either, and failing
  would stop every sync for good. Both make the round **unsteady** (`snapshot.unsteady` in the answer's issues):
  its records are imported, but it is not complete. In the capture `total` stayed 46 on all 46 pages and the end
  came at 46. A round is complete only when its paging was steady and the import refused nothing; only such a round
  is saved as the last sync. One that also had no restart is saved `whole`, which the deletion rule below needs.
- **A 401 on the first page after `memberAuthorizations` took the token is `snapshot.not-enabled`**, not
  `session.expired`: LinkedIn refuses a new app's data reads for hours after the consent (see
  [troubleshooting](../troubleshooting.md)), while `memberAuthorizations` answers at once. A 401 once a page of the
  round answered is `session.expired`.
- **Records gone from a newer snapshot are deleted by cli-core's sweep, only after two whole rounds agree.**
  `ingestLinkedin`'s `complete: { since: <round start> }` (cli-core#3631, store v90) deletes a record no file of the
  round lists any more, per file, and holds a file that would lose more than half of ten or more records, or all
  of them (`receipt.sweep.units[].held`); `sync --allow-deletions <count>` maps to its `allowDeletions`. lnkd passes
  `complete` only when (`deletionsFor` in `src/sync.ts`): this round is whole (read to "No data found" in one round,
  steady paging, no restart in this run or an earlier one); the last saved round was whole too; and every row of
  that round is in this one. Rows are compared by a short hash per row (`src/round-rows.ts`, no text), kept in
  `round-rows.json` beside the checkpoint, so a table cut short while new rows arrived still holds. A file LinkedIn
  cuts short below cli-core's hold (24 of 40 rows) would otherwise delete real records; a row that is really gone
  is missing from the next round too and goes then. Two rounds cut short at the same rows look like a real deletion:
  the rule cannot tell them apart. An edited row (a connection's new job) also counts as missing for one round,
  so a busy profile may hold deletions often; comparing the record ids the sweep deletes would avoid that, but
  cli-core does not export its converter's ids yet. A first round, a partial run, an unsteady or restarted round
  never deletes. The answer says why in `deletions.held` (`first-round`, `not-whole`, `previous-not-whole`,
  `rows-missing` with `missing`, rows per domain). Records the
  changelog wrote carry no file, so the sweep never takes them. `paging.total` cannot prove a round whole:
  LinkedIn's docs say it may count too few. The resume check above catches a snapshot rebuilt between two runs at
  the page where the round goes on; a change only in pages already staged and not in the last one is not caught.
- **A new round at most once a day.** A finished round less than 24 hours old and no round in progress: `sync`
  reads no snapshot page, answers `snapshot: "skipped"` with `next_snapshot_at`, and gives no `next` step. A round
  in progress always goes on; `--rescan` starts one now (owner's NEED-3004 A).
- **Fresh messages from the changelog.** `sync` reads `memberChangeLogs` before the snapshot, at most once an hour
  per profile (LinkedIn's advice, NEED-3004 A): `count=10`, `startTime=<last processedAt>` (`0` the first time,
  which the owner's capture of 2026-12-03 answered 200), at most 30 pages; LinkedIn's `startTime` is inclusive, so
  the ids at the cursor's instant are kept and skipped. The cursor, those ids, the read time, the URN map and the
  finished ids live in the store's sync state under `changes`. Only `messages` events become records, as
  `linkedin-live:<resourceId>` in the snapshot's thread (the thread URN's suffix is the snapshot's CONVERSATION
  ID): a CREATE inserts, an UPDATE replaces the text of a record lnkd holds, a DELETE deletes it. Of one
  `activityId` the latest processed wins; a FAILURE alone, another resource, or a field LinkedIn could not process
  is counted and skipped. An UPDATE of a message only the snapshot holds waits for the next snapshot. A changelog
  failure (429, 401 before LinkedIn enables it) is an issue of the answer, and the snapshot part still runs.
  The read has the run's time but not its `--max-pages`; stopped early, it saves what it has and `more: true`, and the
  next run reads on without the hour's wait. A refused or unreachable change sets `gap`, cleared by a whole
  snapshot round that starts 48 hours or more after it: LinkedIn's snapshot lags, so an earlier one proves nothing.
- **One sync of a profile at a time.** The staged pages and the changelog cursor have one writer: `sync.lock` beside the
  checkpoint. The run releases it on a timeout or a signal too.
- **One message, two sources.** No id is shared: the snapshot's message id is a hash with the sender's profile URL,
  which an event lacks. The twin rule: same thread, same direction, same text after whitespace folding, the
  snapshot's DATE within 10 minutes of the event's `capturedAt` (LinkedIn's advice), nearest first, each snapshot
  message paired once. In the owner's probe of 2026-12-05 six fresh messages each had a snapshot row whose DATE was
  their `createdAt` and `deliveredAt` to the second and 0 to 1 s from their `capturedAt`, and all six were already in
  that snapshot, so the window has a wide margin. One changelog author was tied to one profile page, with no
  conflict. A fresh message whose twin the store already holds is not written; after each round the fresh records
  whose twin arrived are deleted. Their ids are kept for
  28 days (the changelog's reach), so a late UPDATE or a replay cannot bring them back. A round that found no owner
  reads every message as incoming, so it replaces nothing (`snapshot.no-owner`); lnkd knows it only from the
  converter's issue text.
- **Senders the changelog names by URN.** cli-core names a sender only through a person record, so an inbound fresh
  message of a URN lnkd cannot tie to a profile page gets a person record `linkedin-member:<urn>` named
  "LinkedIn member #n" (owner's NEED-3003 A with a number per URN, never reused, so two people never merge). A URN
  is tied to a profile page by an exact twin, or by a snapshot thread with exactly one other person; a URN seen with
  two pages is never tied again. Once tied, its fresh messages name the snapshot's person and the placeholder record
  is deleted. A deleted placeholder's person entity stays in the store, flagged for the owner, as cli-core keeps an
  entity an import made.
- **One `messages` permission key.** `deny messages` stops `messages …` and `search messages` by their own key.
  `chats list|show`, `sync`, `api member-snapshot-data` and `api member-change-logs` list it in `alsoChecks`
  (`src/messages-permission.ts`), and since cli-core 3.20 a `deny` on such a key refuses them in discovery, over MCP
  and on the CLI, with the owner's fix line (WC-PERM-4, review SEC-2). The CLI's own `preAction` hook is gone.
- **A refused row keeps the round from the last-sync mark.** The sync answers `complete: false` with the refusal as
  an issue and does not save the round as the last sync. Since cli-core 3.13 a large table is fitted to the store's
  limit (cli-core#3638) instead of refused.
- **`status`** reads only this computer: the round in progress from the checkpoint, in `progressOf`'s shape
  (WC-LIFE-14), and the last complete round from the store's sync state.
- **Deleting the copy** is cli-core's `account remove --delete-data`, mounted as notion-cli mounts it. `session end`
  deletes only the token. LinkedIn offers no revoke call for this token: the member removes the app under
  [Permitted Services](https://www.linkedin.com/psettings/permitted-services), which `session end` and the security
  page name. cli-core's `account remove` answer has no place for such a note.
- **Message reads.** cli-core's `importedReadCommands` mounts `chats list|show`, `messages list|show|context` and
  `search messages` over the store, with cli-core's shared words (NEED-3005 A); nothing in them connects or writes.
  Its account is the member `session start` recorded, through cli-core's own fallback. They belong to the data
  portability profile; on a posting profile they read that author's account, which holds no messages.

## Posts

cli-core's content domain, as a channel that publishes on create (`addContentCommands({ publishes })` over
`ContentPublisher`, cli-core 3.14): `posts create|delete`, `posts list|show` from the copy, and `posts
update|publish|unpublish` that refuse with the reason. The kind `content` runs `contentPublishContract` over the
adapter (`src/linkedin/posts.test.ts`).

- **Two profiles (branch B).** LinkedIn adds no other product to the data portability app (FIND-2996), so posting is
  a second app (Share on LinkedIn, OpenID Connect) and a second profile. `session start` asks `memberAuthorizations`
  first; a 403 there (a posting token, live FIND-2997) is followed by `/v2/userinfo`, whose `sub` is the author
  `urn:li:person:<sub>`, kept in the profile's entry beside the token (`src/sign-in.ts`). `sync` and `api` on a
  posting profile, and `posts create` on a data portability one, refuse with the other profile's setup. Nothing
  picks a profile.
- **Wire format** in one place, `src/linkedin/posts.ts`: `Linkedin-Version: 202611` for posts, images and videos,
  202312 stays for data portability. All fifteen reserved little-text characters are escaped; live, an escaped
  `#word` still becomes a hashtag (FIND-2999).
- **Uploads** go to `www.linkedin.com` only, refused before any byte or token on another host. Images carry the token
  (live, FIND-2997); video parts do not (live, FIND-3004).
- **Video posts, live (FIND-3004).** `w_member_social` registers a video; a 6.3 MB file went up in two parts, each
  PUT answered 200 with an ETag without quotes, and the finalize 200. The token may read the video's status, which was
  `AVAILABLE` about 10 s after the finalize, so `prepare` reads it every 5 s for up to two minutes before the post
  (a run that stops ends the wait):
  `PROCESSING_FAILED` is `posts.video-failed`, still processing after that is `posts.video-processing`, and nothing
  is posted either way. A 403 on that read falls back to posting at once. The post answered 201 with an id of kind
  `urn:li:ugcPost:` where a text post's is `urn:li:share:` (FIND-2998); lnkd keeps whatever `x-restli-id` names. The
  delete answered 204, and 404 for the same post again.
- **Never sent twice.** A post's answer lost or a 5xx is `outcome_unknown`; `retrying` resends a write only on 429.
- **Agents:** posting commands are never MCP tools (NEED-2994 A; cli-core sets `mcp: false` for a channel that
  publishes on create). The skill tells an agent to write the text and hand the owner the command.
- **Stored:** the whole text, URN, time and visibility per post (NEED-2997 B), under the author's account.
- **Visibility** has no default (NEED-3007 C).

## Not built yet

Changelog events of other resources (invitations, posts, profile edits) are counted and dropped.

## Open questions for the owner

None open here; the plan keeps the answered ones (NEED-3002 category, NEED-2978 live capture of 2026-12-03).

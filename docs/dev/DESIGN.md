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
- **Read-only.** No command writes to LinkedIn.
- **What it never does:** no browser session, no cookies, no LinkedIn web-app ("Voyager") API, no scraping, no
  lookups of other members, no writes. The token is never an argument, never printed, never in a log or run record.

## Answers

- **Category:** messenger
- **Content languages:** en, ru, es
- **Sign-in:** an API token or key
- **The API:** official API documentation only
- **API description:** none
- **How people filter:** by time, by person, by words in the text
- **Never in the store, a log or the output:** tokens and passwords
- **Untrusted input:** messages from other people, names and titles set by others, links

No category fits cleanly: the data is a person's messages and contacts, read in bulk from a snapshot, never live.
Until the owner decides (NEED-2976 in the plan), lnkd takes its command words and its parity list from the
`messenger` category. The identity says
`messenger: false`, as github-cli's does, until lnkd has message commands: with `true`, cli-core's help and skills
point at `messages list` and `search messages`, which do not exist here yet.

## Commands on PATH

Three bins run the same file: `lnkd`, `wcat-linkedin` (the name the owner chose) and `wcat-lnkd` (the name `new`
writes, which WireCat's launcher and `cli-dev lint`'s `wcat-bin-name` rule expect), as github-cli ships its three.

## Reference CLI

github-cli for the wiring: a token through cli-core's `tokenSessionCommand`, an `api` group through cli-core's
`serviceApiCommand`, a strict fake of the service. whatsapp-cli and tg-cli for message and chat words once records
reach the store.

## Content languages

Languages: en, ru, es.

## Further answers

- **The API in three reads** (`src/linkedin/manifest.ts`): `memberAuthorizations` (whose token it is),
  `memberSnapshotData` and `memberChangeLogs` (the last 28 days of changes). `memberSnapshotData` is the full copy,
  one domain's rows per page, with `start` a page index. Past the last page LinkedIn answers 404. Its page gives
  only the message "No data found for this memberId"; the rest of that body is assumed until the live capture.
  `--domain` is an enum of LinkedIn's documented domains, corrected by a third party's live findings, so a typo is
  refused before it spends the daily quota. Every request carries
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
- **Pace:** 30 requests a minute, burst 3. LinkedIn publishes no number, only daily limits per app and member.

## Known differences from github-cli

- **The verify is not `manifestVerify`.** cli-core's `manifestVerify` (3.8.12, `ManifestVerifyOptions`) takes no
  failure hook, so it would map every refusal its own way and lose `session.token-refused`, `session.no-member` and
  `session.expired`; it also sends no extra headers, and every DMA read asks for `Linkedin-Version`. For
  `memberSnapshotData` the
  [docs describe](https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-snapshot-api)
  a 426 `NONEXISTENT_VERSION` for any version but 202312; what `memberAuthorizations` and `memberChangeLogs` answer
  without it is unknown until the live capture. `src/commands/session.ts` sends the same read through
  `serviceApiCall`, which takes both. cli-core gap G8 adds headers to `manifestVerify`; lnkd moves to it only if it
  also gains a failure hook.
- **No generated files.** No `spec/`, `scripts/generate.ts` or `src/generated/`: the manifest is hand-written, and
  the `api` group gets no schemas.
- **The fake is hand-written** from LinkedIn's pages and a third party's findings (`src/testing/fake-linkedin.ts`),
  not `fakeApi` from a spec. Its shapes are corrected after the owner's live capture.

## Not built yet

`sync` and `status` into the store (slice 2, through cli-core's `linkedin` provider and `envelopeOfLinkedin`), the
read commands and MCP over the copy, and the agent skill (slice 3).

## Open questions for the owner

See the plan: NEED-2976 (category and where records live), NEED-2978 (one live capture on the owner's account).

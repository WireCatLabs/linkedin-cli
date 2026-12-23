import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { type KeyringStore, memoryKeyring } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { neverAnswers } from "@wirecat/cli-core/testing"
import { expect, it } from "vitest"
import { stagedPages } from "./staged-pages.js"
import { checkpointFor } from "./sync.js"
import { FAKE_MEMBER, FAKE_TOKEN, fakeLinkedIn, SNAPSHOT, type SnapshotPage } from "./testing/fake-linkedin.js"
import { runCli } from "./testing/harness.js"

const SNAPSHOT_PATH = "/rest/memberSnapshotData"
const OWNER = "https://linkedin.com/in/acme-test-owner"

type Profile = { keyring: KeyringStore; env: NodeJS.ProcessEnv }

/** A fresh store and a profile signed in with `session start`, which records its member, as the owner's would. */
const signedInProfile = async (): Promise<Profile> => {
  const keyring = memoryKeyring()
  const home = mkdtempSync(join(tmpdir(), "lnkd-sync-"))
  const env = { MESSAGING_STORE: join(home, "wirecat.db"), WCLNKD_STATE_DIR: join(home, "state") }
  const started = await runCli(["personal", "session", "start", "--json"], { keyring, env, stdin: FAKE_TOKEN })
  expect(started.code).toBe(0)
  return { keyring, env }
}

const withStore = async <T>(env: NodeJS.ProcessEnv, work: (store: Awaited<ReturnType<typeof openStore>>) => T) => {
  const store = await openStore({ path: env.MESSAGING_STORE as string, env: { ...process.env, ...env } })
  try {
    return await work(store)
  } finally {
    await store.close()
  }
}

const storedRecords = (env: NodeJS.ProcessEnv) =>
  withStore(
    env,
    async (store) => (await store.records.list({ provider: "linkedin", account: FAKE_MEMBER, limit: 500 })).items,
  )

const checkpointOf = (profile: Profile) => checkpointFor({ ...process.env, ...profile.env }, "personal")
const stagedOf = (profile: Profile) => stagedPages(checkpointOf(profile)).folder

/** One INBOX message per page, a day apart, so a page is told apart by its row. */
const inboxPage = (body: string, day: number): SnapshotPage => ({
  domain: "INBOX",
  rows: [
    {
      "CONVERSATION ID": "2-fake-conversation-1",
      "CONVERSATION TITLE": "",
      FROM: "Anna Testova",
      "SENDER PROFILE URL": "https://www.linkedin.com/in/acme-test-person-1",
      TO: "Test Owner",
      "RECIPIENT PROFILE URLS": "https://www.linkedin.com/in/acme-test-owner",
      DATE: `2026-01-0${day + 1} 10:00:00 UTC`,
      SUBJECT: "",
      CONTENT: body,
      FOLDER: "INBOX",
      ATTACHMENTS: "",
    },
  ],
})

const sync = (profile: Profile, service = fakeLinkedIn(), ...flags: string[]) =>
  runCli(["personal", "sync", ...flags, "--json"], { ...profile, service })

const status = async (profile: Profile) => {
  const ran = await runCli(["personal", "status", "--json"], profile)
  expect(ran.code, ran.err).toBe(0)
  return ran.json()
}

const starts = (service: ReturnType<typeof fakeLinkedIn>) =>
  service.calls.filter(({ path }) => path === SNAPSHOT_PATH).map(({ query }) => Number(query.start))

const item = (ran: { json: () => Record<string, unknown> }) => ran.json().item as Record<string, unknown>

it("sync reads each page once up to LinkedIn's No data found, and imports the round whole", async () => {
  const profile = await signedInProfile()
  const service = fakeLinkedIn()
  const ran = await sync(profile, service)
  expect(ran.code, ran.err).toBe(0)
  expect(starts(service)).toEqual([...SNAPSHOT.keys(), SNAPSHOT.length])
  expect(service.calls[0]?.path).toBe("/rest/memberAuthorizations")
  expect(service.refusals).toEqual([])
  expect(ran.json().meta).not.toHaveProperty("complete", false)
  expect(item(ran)).toMatchObject({
    state: "complete",
    provider: "linkedin",
    complete: true,
    stopped: null,
    restarted: false,
    progress: { done: SNAPSHOT.length, total: SNAPSHOT.length, requests: SNAPSHOT.length + 1 },
    round_started_at: null,
    synced: {
      pages: SNAPSHOT.length,
      domains: { login: 1, SKILLS: 1, PROFILE: 1, INVITATIONS: 1, INBOX: 5, ENDORSEMENTS: 2, CONNECTIONS: 2 },
    },
    receipt: { refused: 0, deleted: 0, waiting: [], unmatched: [], errors: [], truncated: false },
  })
  expect(existsSync(checkpointOf(profile))).toBe(false)
  expect(await status(profile)).toMatchObject({
    item: { state: "complete", done: SNAPSHOT.length, total: SNAPSHOT.length, last_sync: { pages: SNAPSHOT.length } },
  })
})

it("the round is imported as one archive: the owner's own message is outgoing, a two-page table is one document", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile)).code).toBe(0)
  const records = await storedRecords(profile.env)
  const messages = records.filter(({ type }) => type === "message")
  const mine = messages.find(({ fields }) => fields.body === "Thanks, Anna")
  expect(mine?.fields.direction).toBe("out")
  expect(records.some(({ type, externalId }) => type === "person" && externalId === OWNER)).toBe(false)
  const endorsements = records.find(({ externalId }) => externalId === "file:ENDORSEMENTS.csv")
  expect(endorsements?.fields.text).toContain("Testing")
  expect(endorsements?.fields.text).toContain("Probing")
  // LinkedIn's copy holds identical rows; the same row on a later page is a third message, never the first again.
  const hello = messages
    .filter(({ fields }) => fields.body === "Hello from the fake")
    .map(({ externalId }) => externalId)
  expect(hello).toHaveLength(3)
  expect(new Set(hello).size).toBe(3)
})

it("a page of several domains is read whole", async () => {
  const profile = await signedInProfile()
  const [login, skills, ...rest] = SNAPSHOT as SnapshotPage[]
  const ran = await sync(profile, fakeLinkedIn({ pages: [[login as SnapshotPage, skills as SnapshotPage], ...rest] }))
  expect(ran.code, ran.err).toBe(0)
  expect(item(ran)).toMatchObject({
    progress: { total: SNAPSHOT.length - 1 },
    synced: { domains: { login: 1, SKILLS: 1, CONNECTIONS: 2 } },
  })
})

it("a row that is not text is refused as unreadable, and nothing is imported", async () => {
  const profile = await signedInProfile()
  const malformed: SnapshotPage = { domain: "SKILLS", rows: [JSON.parse('{"Name":7}')] }
  const ran = await sync(profile, fakeLinkedIn({ pages: [SNAPSHOT[0] as SnapshotPage, malformed] }))
  expect(ran.json()).toMatchObject({ error: { code: "invalid_response", reason: "snapshot.unreadable" } })
  expect(await storedRecords(profile.env)).toEqual([])
})

it("a run its budget stops answers partial with the same command next, and the rerun goes on from there", async () => {
  const profile = await signedInProfile()
  const first = fakeLinkedIn()
  const stopped = await sync(profile, first, "--max-pages", "4")
  expect(stopped.code, stopped.err).toBe(0)
  expect(starts(first)).toEqual([0, 1, 2, 3])
  expect(stopped.json()).toMatchObject({
    item: { state: "partial", stopped: "requests", progress: { done: 4, total: SNAPSHOT.length, requests: 4 } },
    meta: { complete: false },
    next: [{ kind: "command", command: "sync", args: { max_pages: 4 }, safe_to_auto_execute: true }],
  })
  expect(await storedRecords(profile.env)).toEqual([])
  expect(await status(profile)).toMatchObject({
    item: { state: "partial", done: 4, total: SNAPSHOT.length, remaining: SNAPSHOT.length - 4, last_sync: null },
    next: [{ command: "sync" }],
  })
  const second = fakeLinkedIn()
  const resumed = await sync(profile, second)
  expect(resumed.code, resumed.err).toBe(0)
  // Page 3 again first: the check that LinkedIn's pages did not move since the last run.
  expect(starts(second)).toEqual([...SNAPSHOT.keys(), SNAPSHOT.length].slice(3))
  expect(item(resumed)).toMatchObject({ state: "complete", synced: { pages: SNAPSHOT.length } })
  const whole = await signedInProfile()
  const once = item(await sync(whole))
  expect((item(resumed).receipt as Record<string, unknown>).created).toBe(
    (once.receipt as Record<string, unknown>).created,
  )
})

it("a paging.total that changes during the round keeps the pages read, but the round is not a whole copy", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "3")).code).toBe(0)
  const grown = fakeLinkedIn({ total: SNAPSHOT.length + 5 })
  const ran = await sync(profile, grown)
  expect(ran.code, ran.err).toBe(0)
  expect(starts(grown)).toEqual([...SNAPSHOT.keys(), SNAPSHOT.length].slice(2))
  expect(ran.json()).toMatchObject({
    item: { state: "complete", synced: { pages: SNAPSHOT.length } },
    meta: { complete: false, issues: [{ reason: "snapshot.unsteady", source: "/paging/total" }] },
  })
  expect(await status(profile)).toMatchObject({
    item: { state: "partial", last_sync: { pages: SNAPSHOT.length, unsteady: true } },
  })
})

it("a rerun whose staged pages are gone starts the round over", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "3")).code).toBe(0)
  rmSync(join(stagedOf(profile), "1.json"))
  const service = fakeLinkedIn()
  expect((await sync(profile, service)).code).toBe(0)
  expect(starts(service)[0]).toBe(0)
})

it("a round whose checkpoint was lost leaves no staged page behind", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "6")).code).toBe(0)
  rmSync(checkpointOf(profile))
  const service = fakeLinkedIn()
  expect((await sync(profile, service, "--max-pages", "1")).code).toBe(0)
  expect(starts(service)).toEqual([0])
  expect(readdirSync(stagedOf(profile))).toEqual(["0.json"])
})

it("staged pages are private: the folder 0700, each page 0600, and none in the shared store", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "2")).code).toBe(0)
  // Windows has no POSIX modes: its stat reports 0o666 whatever chmod set.
  if (process.platform !== "win32") {
    expect(statSync(stagedOf(profile)).mode & 0o777).toBe(0o700)
    for (const page of readdirSync(stagedOf(profile)))
      expect(statSync(join(stagedOf(profile), page)).mode & 0o777).toBe(0o600)
  }
  const key = { provider: "linkedin", account: FAKE_MEMBER }
  expect(await withStore(profile.env, (store) => store.sync.syncState(key, "snapshot-page:0"))).toBeUndefined()
})

it("pages an earlier version staged in the shared store are deleted at the next sync", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "1")).code).toBe(0)
  const key = { provider: "linkedin", account: FAKE_MEMBER }
  const legacy = ["snapshot-pages", "snapshot-page:0", "snapshot-page:1", "snapshot-page:2"]
  await withStore(profile.env, async (store) => {
    await store.sync.setSyncState(key, "snapshot-pages", "3")
    for (const name of legacy.slice(1)) await store.sync.setSyncState(key, name, '[{"snapshotDomain":"INBOX"}]')
  })
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "1")).code).toBe(0)
  const left = await withStore(profile.env, async (store) =>
    (await Promise.all(legacy.map(async (name) => ((await store.sync.syncState(key, name)) ? name : "")))).filter(
      Boolean,
    ),
  )
  expect(left).toEqual([])
})

it("a round resumed after LinkedIn rebuilt its snapshot starts over in the same run and says so", async () => {
  const profile = await signedInProfile()
  const a = inboxPage("A", 2)
  const b = inboxPage("B", 1)
  const c = inboxPage("C", 0)
  const n = inboxPage("N", 3)
  expect((await sync(profile, fakeLinkedIn({ pages: [a, b, c] }), "--max-pages", "1")).code).toBe(0)
  // Next day N arrived, newest first: every row moved one page on, so page 0 no longer holds A.
  const shifted = fakeLinkedIn({ pages: [n, a, b, c] })
  const ran = await sync(profile, shifted)
  expect(ran.code, ran.err).toBe(0)
  expect(starts(shifted)).toEqual([0, 0, 1, 2, 3, 4])
  expect(item(ran)).toMatchObject({ state: "complete", complete: true, restarted: true })
  const bodies = (await storedRecords(profile.env))
    .filter(({ type }) => type === "message")
    .map(({ fields }) => fields.body)
    .sort()
  expect(bodies).toEqual(["A", "B", "C", "N"])
})

it("a resumed run of one page still moves on: the check rides on that page's budget", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "2")).code).toBe(0)
  const service = fakeLinkedIn()
  const ran = await sync(profile, service, "--max-pages", "1")
  expect(starts(service)).toEqual([1, 2])
  expect(ran.json()).toMatchObject({
    item: { state: "partial", restarted: false, progress: { done: 3, requests: 2 } },
    next: [{ command: "sync", args: { max_pages: 1 } }],
  })
})

it("a profile signed in again as another member drops the first member's staged pages", async () => {
  const profile = await signedInProfile()
  const other = "urn:li:person:oThErMeMbEr"
  expect(
    (
      await sync(
        profile,
        fakeLinkedIn({ pages: [inboxPage("secret of A", 0), SNAPSHOT[0] as SnapshotPage] }),
        "--max-pages",
        "1",
      )
    ).code,
  ).toBe(0)
  const again = await runCli(["personal", "session", "start", "--json"], {
    ...profile,
    service: fakeLinkedIn({ member: other }),
    stdin: FAKE_TOKEN,
  })
  expect(again.code, again.err).toBe(0)
  expect(await status(profile)).toMatchObject({ item: { account: other, done: 0 } })
  const service = fakeLinkedIn({ member: other })
  const ran = await sync(profile, service, "--max-pages", "1")
  expect(ran.code, ran.err).toBe(0)
  // A fresh round, not the first member's resumed and then restarted by the page check.
  expect(starts(service)).toEqual([0])
  expect(item(ran)).toMatchObject({ restarted: false })
  const staged = readdirSync(stagedOf(profile)).map((page) => readFileSync(join(stagedOf(profile), page), "utf8"))
  expect(staged.join()).not.toContain("secret of A")
})

it("a snapshot LinkedIn keeps rebuilding between runs is named, with the way through", async () => {
  const profile = await signedInProfile()
  const days = ["A", "B", "C", "D", "E"].map((body, day) => inboxPage(body, day)).reverse()
  const newest = (count: number) => fakeLinkedIn({ pages: days.slice(days.length - count) })
  expect((await sync(profile, newest(3), "--max-pages", "1")).code).toBe(0)
  const once = await sync(profile, newest(4), "--max-pages", "1")
  expect(once.json()).toMatchObject({ item: { restarted: true } })
  expect(JSON.stringify(once.json().meta)).not.toContain("snapshot.restarting")
  const twice = await sync(profile, newest(5), "--max-pages", "1")
  expect(twice.json()).toMatchObject({
    item: { state: "partial", restarted: true },
    meta: { issues: [expect.objectContaining({ reason: "snapshot.restarting" })] },
  })
})

it("a page LinkedIn sends again with its keys in another order is the same page", async () => {
  const profile = await signedInProfile()
  const page = inboxPage("A", 0)
  const [row] = page.rows
  const reordered: SnapshotPage = { domain: "INBOX", rows: [Object.fromEntries(Object.entries(row ?? {}).reverse())] }
  expect((await sync(profile, fakeLinkedIn({ pages: [page, inboxPage("B", 1)] }), "--max-pages", "1")).code).toBe(0)
  const service = fakeLinkedIn({ pages: [reordered, inboxPage("B", 1)] })
  const ran = await sync(profile, service)
  expect(item(ran)).toMatchObject({ state: "complete", restarted: false })
  expect(starts(service)).toEqual([0, 1, 2])
})

it("--rescan drops a round in progress and starts from the first page", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile, fakeLinkedIn(), "--max-pages", "3")).code).toBe(0)
  const service = fakeLinkedIn()
  const ran = await sync(profile, service, "--rescan", "--max-pages", "2")
  expect(starts(service)).toEqual([0, 1])
  expect(item(ran)).toMatchObject({ progress: { done: 2 } })
})

it("LinkedIn's end before paging.total imports the pages, but the round is not a whole copy", async () => {
  const profile = await signedInProfile()
  const short = await sync(profile, fakeLinkedIn({ total: SNAPSHOT.length + 2 }))
  expect(short.code, short.err).toBe(0)
  expect(short.json()).toMatchObject({
    item: { state: "complete", synced: { pages: SNAPSHOT.length } },
    meta: { complete: false, issues: [{ reason: "snapshot.unsteady" }] },
  })
  expect((await storedRecords(profile.env)).length).toBeGreaterThan(0)
  expect(await status(profile)).toMatchObject({ item: { last_sync: { unsteady: true } } })
})

it("a sync reads past paging.total until LinkedIn's No data found, as its docs say total may count too few", async () => {
  const profile = await signedInProfile()
  const fewer = fakeLinkedIn({ total: 3 })
  const ran = await sync(profile, fewer)
  expect(ran.code, ran.err).toBe(0)
  expect(starts(fewer)).toEqual([...SNAPSHOT.keys(), SNAPSHOT.length])
  expect(item(ran)).toMatchObject({ synced: { pages: SNAPSHOT.length } })
  expect(await status(profile)).toMatchObject({ item: { done: SNAPSHOT.length, total: SNAPSHOT.length } })
})

it("a page with no domain past paging.total is not the end: the round is incomplete", async () => {
  const profile = await signedInProfile()
  const ran = await sync(profile, fakeLinkedIn({ emptyPastEnd: true }))
  expect(ran.json()).toMatchObject({ error: { reason: "snapshot.incomplete" } })
  expect(await storedRecords(profile.env)).toEqual([])
})

it("a 404 without LinkedIn's No data found fails the run and keeps the pages read for the next one", async () => {
  const profile = await signedInProfile()
  const ran = await sync(profile, fakeLinkedIn({ strayNotFoundAt: 2 }))
  expect(ran.code).not.toBe(0)
  expect(ran.json()).toMatchObject({ error: { code: "not_found" } })
  expect(ran.json().error).not.toHaveProperty("reason", "snapshot.no-data")
  expect(await storedRecords(profile.env)).toEqual([])
  expect(await status(profile)).toMatchObject({ item: { state: "partial", done: 2 } })
  const service = fakeLinkedIn()
  expect((await sync(profile, service)).code).toBe(0)
  expect(starts(service).slice(0, 2)).toEqual([1, 2])
})

it("a snapshot that never ends stops at the page bound as incomplete", async () => {
  const profile = await signedInProfile()
  const first = fakeLinkedIn({ endless: true })
  const partial = await sync(profile, first, "--max-pages", "1000")
  expect(partial.json()).toMatchObject({ item: { state: "partial", progress: { total: null } } })
  expect(await status(profile)).toMatchObject({ item: { state: "partial", total: null } })
  const second = fakeLinkedIn({ endless: true })
  const ran = await sync(profile, second, "--max-pages", "1000")
  expect(ran.json()).toMatchObject({ error: { reason: "snapshot.incomplete" } })
  expect(Math.max(...starts(first), ...starts(second))).toBe(400)
  expect(await storedRecords(profile.env)).toEqual([])
  expect(existsSync(checkpointOf(profile))).toBe(false)
  expect(existsSync(stagedOf(profile))).toBe(false)
})

it("a snapshot of pages with no rows is refused as empty and never marked as a sync", async () => {
  const profile = await signedInProfile()
  const ran = await sync(
    profile,
    fakeLinkedIn({
      pages: [
        { domain: "SKILLS", rows: [] },
        { domain: "INBOX", rows: [] },
      ],
    }),
  )
  expect(ran.json()).toMatchObject({ error: { code: "provider_error", reason: "snapshot.empty" } })
  expect(await status(profile)).toMatchObject({ item: { last_sync: null, done: 0 } })
})

it("a 401 after pages of the round answered means the token expired, in this run or a later one", async () => {
  const profile = await signedInProfile()
  const now = await sync(profile, fakeLinkedIn({ expiresAt: 2 }))
  expect(now.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.expired" } })
  const later = await signedInProfile()
  expect((await sync(later, fakeLinkedIn(), "--max-pages", "2")).code).toBe(0)
  const resumed = await sync(later, fakeLinkedIn({ expiresAt: 2 }))
  expect(resumed.json()).toMatchObject({ error: { reason: "session.expired" } })
})

it("rows the store refuses make the answer incomplete with issues, and the round is not marked as a sync", async () => {
  const profile = await signedInProfile()
  // A domain's table is a document titled by its file name, which cli-core does not clip to the store's 500.
  const huge: SnapshotPage = { domain: "A".repeat(600), rows: [{ Link: "https://example.com" }] }
  const ran = await sync(profile, fakeLinkedIn({ pages: [...SNAPSHOT, huge] }))
  expect(ran.code, ran.err).toBe(0)
  expect(ran.json()).toMatchObject({
    item: { state: "complete", receipt: { refused: 1 } },
    meta: { complete: false, issues: [expect.objectContaining({ code: "validation_error" })] },
  })
  expect(await status(profile)).toMatchObject({ item: { last_sync: null } })
})

it("a sync after a round with refused rows still says the copy is not whole", async () => {
  const profile = await signedInProfile()
  expect(item(await sync(profile))).toMatchObject({ complete: true })
  const huge: SnapshotPage = { domain: "A".repeat(600), rows: [{ Link: "https://example.com" }] }
  await sync(profile, fakeLinkedIn({ pages: [...SNAPSHOT, huge] }), "--rescan")
  const later = await sync(profile)
  expect(later.json()).toMatchObject({
    item: { snapshot: "skipped", complete: false },
    meta: { complete: false, issues: [expect.objectContaining({ reason: "snapshot.refused" })] },
  })
})

it("a second sync of the profile is refused while one runs, and the first one ends whole", async () => {
  const profile = await signedInProfile()
  const service = fakeLinkedIn()
  let second: Awaited<ReturnType<typeof sync>> | undefined
  const busy = {
    ...service,
    fetch: (async (input, init) => {
      if (second === undefined && String(input).includes("start=2")) {
        second = await sync(profile, fakeLinkedIn(), "--rescan")
      }
      return service.fetch(input, init)
    }) as typeof service.fetch,
  }
  const first = await sync(profile, busy)
  expect(second?.json()).toMatchObject({ error: { code: "provider_unavailable", reason: "sync.running" } })
  expect(item(first)).toMatchObject({ complete: true })
  expect((await sync(profile)).code).toBe(0)
})

it("sync runs in a recorded run named after it, and ends in timeout when LinkedIn never answers", async () => {
  const profile = await signedInProfile()
  const recorded = await runCli(["--record", "personal", "sync", "--json"], { ...profile, service: fakeLinkedIn() })
  expect(recorded.code, recorded.err).toBe(0)
  const runId = (recorded.json().meta as { run_id: string }).run_id
  const shown = await runCli(["runs", "show", runId, "--json"], profile)
  expect(shown.json().item).toMatchObject({ command: "sync" })
  expect(shown.out).not.toContain(FAKE_TOKEN)
  const silent = await runCli(["--timeout", "200ms", "personal", "sync", "--json"], {
    ...profile,
    service: { fetch: neverAnswers },
  })
  expect(silent.json()).toMatchObject({ error: { code: "timeout" } })
  const after = await runCli(["personal", "sync", "--json"], { ...profile, service: fakeLinkedIn() })
  expect(after.code, after.err).toBe(0)
})

it("a message LinkedIn sends in a page lnkd cannot read never reaches the error or the run record", async () => {
  const profile = await signedInProfile()
  const marker = "acme-test-private-words"
  const broken: SnapshotPage = { domain: "INBOX", rows: [JSON.parse(`{"CONTENT":"${marker}","FOLDER":7}`)] }
  const ran = await runCli(["--record", "personal", "sync", "--json"], {
    ...profile,
    service: fakeLinkedIn({ pages: [broken] }),
  })
  expect(ran.json()).toMatchObject({ error: { reason: "snapshot.unreadable" } })
  expect(`${ran.out}${ran.err}`).not.toContain(marker)
  const runs = await runCli(["runs", "list", "--json"], profile)
  expect(runs.out).not.toContain(marker)
  expect(runs.out).not.toContain(FAKE_TOKEN)
})

it("--offline refuses sync and the api group before any request", async () => {
  const profile = await signedInProfile()
  for (const words of [["sync"], ["api", "member-snapshot-data", "--domain", "INBOX"]]) {
    const service = fakeLinkedIn()
    const refused = await runCli(["--offline", "personal", ...words, "--json"], { ...profile, service })
    expect(refused.code, refused.out).not.toBe(0)
    expect(service.calls).toEqual([])
  }
})

it("status before any sync says so and names sync as the next step, without calling LinkedIn", async () => {
  const profile = await signedInProfile()
  const service = fakeLinkedIn()
  const ran = await runCli(["personal", "status", "--json"], { ...profile, service })
  expect(ran.code, ran.err).toBe(0)
  expect(ran.json()).toMatchObject({
    item: { state: "partial", done: 0, total: null, last_sync: null },
    next: [{ command: "sync" }],
  })
  expect(service.calls).toEqual([])
})

it("status reads a damaged checkpoint or saved round as none, never failing", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile)).code).toBe(0)
  await withStore(profile.env, (store) =>
    store.sync.setSyncState({ provider: "linkedin", account: FAKE_MEMBER }, "snapshot", "{not json"),
  )
  mkdirSync(dirname(checkpointOf(profile)), { recursive: true })
  writeFileSync(checkpointOf(profile), JSON.stringify({ cursor: { start: "x" }, done: 1 }))
  expect(await status(profile)).toMatchObject({ item: { last_sync: null, done: 0 } })
  expect((await sync(profile)).code).toBe(0)
})

it("account remove --delete-data deletes the round's checkpoint, its staged pages and the profile's copy", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile)).code).toBe(0)
  expect((await sync(profile, fakeLinkedIn(), "--rescan", "--max-pages", "2")).code).toBe(0)
  expect(existsSync(checkpointOf(profile))).toBe(true)
  expect(existsSync(stagedOf(profile))).toBe(true)
  const removed = await runCli(["personal", "account", "remove", "--delete-data", "--yes", "--json"], profile)
  expect(removed.code, removed.err).toBe(0)
  expect(existsSync(checkpointOf(profile))).toBe(false)
  expect(existsSync(stagedOf(profile))).toBe(false)
  expect(await status(profile)).toMatchObject({ item: { account: null, last_sync: null } })
  expect(await storedRecords(profile.env)).toEqual([])
  const key = { provider: "linkedin", account: FAKE_MEMBER }
  expect(await withStore(profile.env, (store) => store.sync.syncState(key, "snapshot"))).toBeUndefined()
})

it("a run its deadline stops answers partial with the same timeout next", async () => {
  const profile = await signedInProfile()
  const service = fakeLinkedIn()
  const ran = await runCli(["--timeout", "10s", "personal", "sync", "--json"], { ...profile, service })
  expect(ran.code, ran.err).toBe(0)
  expect(ran.json()).toMatchObject({
    item: { state: "partial", stopped: "requests", progress: { requests: 2 } },
    next: [{ command: "sync", args: { timeout: "10s" } }],
  })
  expect(starts(service)).toEqual([0, 1])
})

it("account remove --dry-run changes nothing; --keep-data forgets the round but keeps the copy searchable", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile)).code).toBe(0)
  expect((await sync(profile, fakeLinkedIn(), "--rescan", "--max-pages", "2")).code).toBe(0)
  const records = await storedRecords(profile.env)
  const dry = await runCli(["personal", "account", "remove", "--delete-data", "--dry-run", "--json"], profile)
  expect(dry.code, dry.err).toBe(0)
  expect(existsSync(checkpointOf(profile))).toBe(true)
  expect(await storedRecords(profile.env)).toEqual(records)
  expect(existsSync(stagedOf(profile))).toBe(true)
  const kept = await runCli(["personal", "account", "remove", "--keep-data", "--yes", "--json"], profile)
  expect(kept.code, kept.err).toBe(0)
  expect(existsSync(checkpointOf(profile))).toBe(false)
  expect(existsSync(stagedOf(profile))).toBe(false)
  expect(await storedRecords(profile.env)).toEqual(records)
})

it("after --keep-data, the copy is deleted by signing in as the same member again and --delete-data", async () => {
  const profile = await signedInProfile()
  expect((await sync(profile)).code).toBe(0)
  expect((await runCli(["personal", "account", "remove", "--keep-data", "--yes", "--json"], profile)).code).toBe(0)
  const refused = await runCli(["personal", "account", "remove", "--delete-data", "--yes", "--json"], profile)
  expect(refused.code).not.toBe(0)
  expect((await storedRecords(profile.env)).length).toBeGreaterThan(0)
  const again = await runCli(["personal", "session", "start", "--json"], { ...profile, stdin: FAKE_TOKEN })
  expect(again.code, again.err).toBe(0)
  const removed = await runCli(["personal", "account", "remove", "--delete-data", "--yes", "--json"], profile)
  expect(removed.code, removed.err).toBe(0)
  expect(await storedRecords(profile.env)).toEqual([])
})

it("a repeat sync of the same snapshot changes nothing in the store", async () => {
  const profile = await signedInProfile()
  const first = item(await sync(profile)).receipt as Record<string, number>
  const before = await storedRecords(profile.env)
  const second = await sync(profile, fakeLinkedIn(), "--rescan")
  expect(second.code, second.err).toBe(0)
  expect(item(second).receipt).toMatchObject({ created: 0, updated: 0, deleted: 0, unchanged: first.created })
  expect(before).toHaveLength(first.created as number)
  expect(await storedRecords(profile.env)).toEqual(before)
})

it("a 404 on the very first page is refused as no copy at all, and the stored copy stays (RISK-2350)", async () => {
  const profile = await signedInProfile()
  const first = item(await sync(profile)).receipt as Record<string, number>
  const empty = await sync(profile, fakeLinkedIn({ pages: [] }), "--rescan")
  expect(empty.code).not.toBe(0)
  expect(empty.json()).toMatchObject({ error: { code: "provider_error", reason: "snapshot.empty" } })
  const again = await sync(profile, fakeLinkedIn(), "--rescan")
  expect(item(again).receipt).toMatchObject({ created: 0, deleted: 0, unchanged: first.created })
})

it("a token of another member than the profile's is refused before any snapshot page is read", async () => {
  const profile = await signedInProfile()
  const service = fakeLinkedIn({ member: "urn:li:person:oThErMeMbEr" })
  const refused = await sync(profile, service)
  expect(refused.json()).toMatchObject({ error: { code: "authentication_error", reason: "sync.other-member" } })
  expect(JSON.stringify(refused.json())).toContain("run `lnkd personal session start` again")
  expect(service.calls.map(({ path }) => path)).toEqual(["/rest/memberAuthorizations"])
})

it("a profile with no member on record is refused before LinkedIn is called", async () => {
  const configFile = join(process.env.WCLNKD_CONFIG_DIR ?? "", "config.json")
  mkdirSync(join(configFile, ".."), { recursive: true })
  writeFileSync(configFile, JSON.stringify({ profiles: { unrecorded: {} } }))
  try {
    const keyring = memoryKeyring({ "linkedin-cli:token:unrecorded": FAKE_TOKEN })
    const service = fakeLinkedIn()
    const refused = await runCli(["unrecorded", "sync", "--json"], { keyring, service })
    expect(refused.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.missing" } })
    expect(service.calls).toEqual([])
  } finally {
    rmSync(configFile, { force: true })
  }
})

it("a 401 on the first page after memberAuthorizations took the token says LinkedIn has not enabled the data", async () => {
  const profile = await signedInProfile()
  const refused = await sync(profile, fakeLinkedIn({ dataNotEnabled: true }))
  const error = (refused.json() as { error: Record<string, unknown> }).error
  expect(error).toMatchObject({ code: "provider_unavailable", reason: "snapshot.not-enabled" })
  expect(String(error.message)).toContain("a few hours")
})

it("a token LinkedIn refuses at memberAuthorizations is session.expired", async () => {
  const profile = await signedInProfile()
  const refused = await sync(profile, fakeLinkedIn({ failWith: 401 }))
  expect(refused.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.expired" } })
})

it("a 429 waits the Retry-After LinkedIn gives, then the sync goes on", async () => {
  const profile = await signedInProfile()
  const waits: number[] = []
  const ran = await runCli(["personal", "sync", "--json"], {
    ...profile,
    service: fakeLinkedIn({ throttleOnce: 7 }),
    sleep: async (ms) => {
      waits.push(ms)
    },
  })
  expect(ran.code, ran.err).toBe(0)
  expect(waits).toContain(7000)
})

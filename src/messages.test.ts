import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type KeyringStore, memoryKeyring } from "@wirecat/cli-base"
import { openStore, type RunOptions } from "@wirecat/cli-core"
import { mcpOverStdio } from "@wirecat/cli-core/testing"
import { describe, expect, it } from "vitest"
import type { ServiceEnvironment } from "./context.js"
import { createProgram, run } from "./program.js"
import {
  type ChangeEvent,
  FAKE_MEMBER,
  FAKE_TOKEN,
  fakeLinkedIn,
  messageEvent,
  SNAPSHOT,
  type SnapshotPage,
} from "./testing/fake-linkedin.js"
import { runCli, signedIn } from "./testing/harness.js"

const HOUR = 3_600_000
const DAY = 24 * HOUR
const ANNA = "urn:li:person:aNnAtEsToVa"
const BEN = "urn:li:person:bEnSaMpLe"
const CARA = "urn:li:person:cArAprObE"
const CHANGES_PATH = "/rest/memberChangeLogs"
const SNAPSHOT_PATH = "/rest/memberSnapshotData"
const PAIR = "2-fake-conversation-pair"

type Profile = { keyring: KeyringStore; env: NodeJS.ProcessEnv }

/** A fresh store, a profile signed in with `session start`, and a clock the test moves. */
const signedInProfile = async () => {
  const keyring = memoryKeyring()
  const home = mkdtempSync(join(tmpdir(), "lnkd-messages-"))
  const env = {
    MESSAGING_STORE: join(home, "wirecat.db"),
    WCLNKD_STATE_DIR: join(home, "state"),
    WCLNKD_CONFIG_DIR: join(home, "config"),
  }
  const started = await runCli(["personal", "session", "start", "--json"], { keyring, env, stdin: FAKE_TOKEN })
  expect(started.code).toBe(0)
  // From the wall clock: the store stamps its writes with it, and a sweep keeps what was written after the round began.
  let at = Date.now()
  return {
    keyring,
    env,
    now: () => new Date(at),
    later: (ms: number) => {
      at += ms
    },
    at: () => at,
  }
}
type Clocked = Awaited<ReturnType<typeof signedInProfile>>

const row = (from: string, slug: string, content: string, date: string, thread = "2-fake-conversation-1") => ({
  "CONVERSATION ID": thread,
  "CONVERSATION TITLE": "",
  FROM: from,
  "SENDER PROFILE URL": `https://www.linkedin.com/in/${slug}`,
  TO: "Test Owner",
  "RECIPIENT PROFILE URLS": "https://www.linkedin.com/in/acme-test-owner",
  DATE: date,
  SUBJECT: "",
  CONTENT: content,
  FOLDER: "INBOX",
  ATTACHMENTS: "",
})

const dateOf = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace("T", " ")} UTC`

const [, , PROFILE, INVITATIONS] = SNAPSHOT as SnapshotPage[]
const CONNECTIONS = SNAPSHOT.at(-1) as SnapshotPage

/** A snapshot whose owner is known (PROFILE, INVITATIONS), with these INBOX rows. */
const snapshotWith = (rows: SnapshotPage["rows"]): SnapshotPage[] => [
  PROFILE as SnapshotPage,
  INVITATIONS as SnapshotPage,
  { domain: "INBOX", rows },
  CONNECTIONS,
]

const OLD = [
  row("Anna Testova", "acme-test-person-1", "Hello from the fake", "2026-01-03 10:00:00 UTC"),
  row("Ben Sample", "acme-test-person-2", "A job at Acme Test?", "2026-01-04 11:00:00 UTC"),
  row("Anna Testova", "acme-test-person-1", "Only us here", "2026-01-04 12:00:00 UTC", PAIR),
]

const sync = (profile: Clocked, service: ReturnType<typeof fakeLinkedIn>, ...flags: string[]) =>
  runCli(["personal", "sync", ...flags, "--json"], { ...profile, service })

const item = (ran: { json: () => Record<string, unknown> }) => ran.json().item as Record<string, unknown>

const listed = async (profile: Profile, chat = "2-fake-conversation-1") => {
  const ran = await runCli(["personal", "messages", "list", chat, "--limit", "100", "--json"], profile)
  expect(ran.code, ran.err).toBe(0)
  return ran.json().items as Record<string, unknown>[]
}

const records = (env: NodeJS.ProcessEnv) =>
  (async () => {
    const store = await openStore({ path: env.MESSAGING_STORE as string, env: { ...process.env, ...env } })
    try {
      return (await store.records.list({ provider: "linkedin", account: FAKE_MEMBER, limit: 500 })).items
    } finally {
      await store.close()
    }
  })()

const liveIds = async (env: NodeJS.ProcessEnv) =>
  (await records(env))
    .filter(({ externalId, deletedAt }) => externalId.startsWith("linkedin-live:") && deletedAt === null)
    .map(({ externalId }) => externalId)

const calls = (service: ReturnType<typeof fakeLinkedIn>, path: string) =>
  service.calls.filter((call) => call.path === path)

describe("message reads over the local copy", () => {
  it("chats, messages and search answer from the store after a sync, and never call LinkedIn", async () => {
    const profile = await signedInProfile()
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))).code).toBe(0)
    const service = fakeLinkedIn()
    const chats = await runCli(["personal", "chats", "list", "--json"], { ...profile, service })
    expect(chats.code, chats.err).toBe(0)
    expect((chats.json().items as { id: string }[]).map(({ id }) => id)).toContain(PAIR)
    expect((await listed(profile)).map(({ text }) => text)).toEqual(["Hello from the fake", "A job at Acme Test?"])
    const found = await runCli(["personal", "search", "messages", "from:anna", "--json"], { ...profile, service })
    expect(found.code, found.err).toBe(0)
    expect((found.json().items as { sender_name: string }[]).every(({ sender_name }) => sender_name === "Anna Testova"))
    const shown = await runCli(["personal", "chats", "show", PAIR, "--json"], { ...profile, service })
    expect(shown.code, shown.err).toBe(0)
    expect(service.calls).toEqual([])
  })

  it("mounts reads only: no send, edit or delete under messages, chats or search", () => {
    const program = createProgram()
    const under = (name: string) =>
      program.commands.find((one) => one.name() === name)?.commands.map((one) => one.name()) ?? []
    expect(under("chats")).toEqual(["list", "show"])
    expect(under("messages")).toEqual(["list", "show", "context"])
    expect(under("search")).toEqual(["messages"])
  })

  it("before any sync the reads answer empty, not an error", async () => {
    const profile = await signedInProfile()
    const ran = await runCli(["personal", "chats", "list", "--json"], profile)
    expect(ran.code, ran.err).toBe(0)
    expect(ran.json().items).toEqual([])
  })
})

describe("fresh messages from the changelog", () => {
  it("a fresh message shows in its chat before the snapshot has it, its sender a numbered LinkedIn member", async () => {
    const profile = await signedInProfile()
    const sent = profile.at() - 2 * HOUR
    const service = fakeLinkedIn({
      pages: snapshotWith(OLD),
      changes: [
        messageEvent({ id: 1, at: sent, author: ANNA, text: "Fresh from Anna" }),
        messageEvent({ id: 2, at: sent + 60_000, text: "Fresh from me" }),
        messageEvent({ id: 3, at: sent + 120_000, author: BEN, text: "Fresh from Ben" }),
      ],
    })
    const ran = await sync(profile, service)
    expect(ran.code, ran.err).toBe(0)
    expect(item(ran).changes).toMatchObject({ state: "read", events: 3, written: { created: 3 } })
    const fresh = (await listed(profile)).filter(({ text }) => String(text).startsWith("Fresh"))
    expect(fresh.map(({ text, sender_name, outgoing }) => [text, sender_name, outgoing])).toEqual([
      ["Fresh from Anna", "LinkedIn member #1", false],
      ["Fresh from me", null, true],
      ["Fresh from Ben", "LinkedIn member #2", false],
    ])
    expect(calls(service, CHANGES_PATH)[0]?.query).toMatchObject({ count: "10", startTime: "0" })
    expect(calls(service, CHANGES_PATH)[0]?.headers["linkedin-version"]).toBe("202312")
    const status = await runCli(["personal", "status", "--json"], profile)
    expect(status.json().item).toMatchObject({ changes: { fresh: 3, unmatched: 0, read_at: expect.any(String) } })
  })

  it("the changelog is read at most once an hour, from the last processedAt on, and an event read twice is one", async () => {
    const profile = await signedInProfile()
    const first = messageEvent({ id: 1, at: profile.at() - HOUR, author: ANNA, text: "One" })
    const changes: ChangeEvent[] = [first]
    const service = fakeLinkedIn({ pages: snapshotWith(OLD), changes })
    expect((await sync(profile, service)).code).toBe(0)
    profile.later(10 * 60_000)
    const soon = fakeLinkedIn({ pages: snapshotWith(OLD), changes })
    const skipped = await sync(profile, soon)
    expect(item(skipped).changes).toMatchObject({ state: "skipped" })
    expect(calls(soon, CHANGES_PATH)).toEqual([])
    profile.later(HOUR)
    changes.push(messageEvent({ id: 2, at: profile.at() - 60_000, processedAt: profile.at() - 1000, text: "Two" }))
    const next = fakeLinkedIn({ pages: snapshotWith(OLD), changes })
    const ran = await sync(profile, next)
    expect(calls(next, CHANGES_PATH)[0]?.query.startTime).toBe(String(first.processedAt))
    expect(item(ran).changes).toMatchObject({ state: "read", events: 1, written: { created: 1 } })
    expect(await liveIds(profile.env)).toHaveLength(2)
  })

  it("more events at one instant than LinkedIn's largest page are reported, and the next read starts after them", async () => {
    const profile = await signedInProfile()
    const instant = profile.at() - HOUR
    const changes = Array.from({ length: 60 }, (_, n) => messageEvent({ id: n + 1, at: instant, text: `Burst ${n}` }))
    const stuck = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))
    expect(item(stuck).changes).toMatchObject({ stuck: true, events: 50 })
    expect(stuck.json()).toMatchObject({
      meta: { complete: false, issues: [expect.objectContaining({ reason: "changes.stuck" })] },
    })

    profile.later(HOUR)
    const next = fakeLinkedIn({ pages: snapshotWith(OLD), changes })
    const ran = await sync(profile, next)
    expect(calls(next, CHANGES_PATH)[0]?.query.startTime).toBe(String(instant + 1))
    expect(item(ran).changes).toMatchObject({ stuck: false, events: 0 })
  })

  const many = (profile: Clocked, count: number) =>
    Array.from({ length: count }, (_, n) =>
      messageEvent({ id: n + 1, at: profile.at() - HOUR + n * 1000, text: `Change ${n}` }),
    )
  const reasons = (ran: { json: () => Record<string, unknown> }) =>
    ((ran.json().meta as { issues?: { reason: string }[] }).issues ?? []).map((one) => one.reason)

  it("a changelog longer than one read is not whole, and the next sync reads on without waiting its hour", async () => {
    const profile = await signedInProfile()
    const changes = many(profile, 700)
    const first = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))
    expect(first.json()).toMatchObject({
      item: { complete: false, changes: { more: true } },
      meta: { complete: false },
      next: [{ command: "sync" }],
    })
    expect(reasons(first)).toContain("changes.more")

    let last = first
    for (let run = 0; run < 5 && (item(last).changes as { more: boolean }).more; run++) {
      profile.later(60_000)
      last = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))
    }
    expect(last.json()).toMatchObject({ item: { complete: true, changes: { more: false } } })
    const status = await runCli(["personal", "status", "--json"], profile)
    expect(status.json().item).toMatchObject({ changes: { fresh: 700 } })
  })

  it("a changelog read with little time keeps its pages, and the runs after it reach the snapshot", async () => {
    const profile = await signedInProfile()
    const changes = many(profile, 60)
    const short = async () => {
      const service = fakeLinkedIn({ pages: snapshotWith(OLD), changes })
      const ran = await runCli(["--timeout", "10s", "personal", "sync", "--json"], { ...profile, service })
      expect(ran.code, ran.err).toBe(0)
      return { ran, first: calls(service, CHANGES_PATH)[0]?.query.startTime }
    }
    const one = await short()
    expect(item(one.ran).changes).toMatchObject({ more: true, written: { created: 19 } })
    expect((one.ran.json().next as unknown[]).length).toBe(1)
    const two = await short()
    expect(Number(two.first)).toBeGreaterThan(0)
    for (let run = 0; run < 12; run++) await short()
    expect(await liveIds(profile.env)).toHaveLength(60)
    expect((await records(profile.env)).some(({ fields }) => fields.body === "Hello from the fake")).toBe(true)
  })

  const lost: [string, (profile: Clocked) => ChangeEvent[]][] = [
    ["refused", (profile) => [messageEvent({ id: 1, at: profile.at() - 60_000, text: "x", thread: "x".repeat(5000) })]],
    [
      "out of reach",
      (profile) =>
        Array.from({ length: 60 }, (_, n) => messageEvent({ id: n + 1, at: profile.at() - HOUR, text: `Burst ${n}` })),
    ],
  ]
  it.each(lost)("a change %s is named until a snapshot round late enough to hold it", async (_, eventsOf) => {
    const profile = await signedInProfile()
    const first = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes: eventsOf(profile) }))
    expect(first.json()).toMatchObject({ item: { snapshot: "read", complete: false, changes: { gap: true } } })

    const quiet = () => sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))
    profile.later(60_000)
    const soon = await quiet()
    expect(item(soon)).toMatchObject({ snapshot: "skipped", complete: false })
    expect(reasons(soon)).toContain("changes.gap")
    profile.later(DAY)
    expect(item(await quiet())).toMatchObject({ snapshot: "read" })
    profile.later(60_000)
    expect(item(await quiet())).toMatchObject({ complete: false })
    profile.later(DAY)
    expect(item(await quiet())).toMatchObject({ snapshot: "read" })
    profile.later(60_000)
    expect(item(await quiet())).toMatchObject({ complete: true, changes: { gap: false } })
  })

  it("an event processed long after its capture is still read, as the cursor follows processedAt", async () => {
    const profile = await signedInProfile()
    const at = profile.at() - 3 * HOUR
    const changes = [
      messageEvent({ id: 1, at, processedAt: at + 1000, text: "Early" }),
      messageEvent({ id: 2, at: at - 74 * 60_000, processedAt: at + 2000, author: ANNA, text: "Late" }),
    ]
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))).code).toBe(0)
    expect(await liveIds(profile.env)).toHaveLength(2)
  })

  it("an edit replaces the text, a delete removes it, and a late replay of a deleted message writes nothing", async () => {
    const profile = await signedInProfile()
    const at = profile.at() - 3 * HOUR
    const changes: ChangeEvent[] = [
      messageEvent({ id: 1, resourceId: "m-1", at, author: ANNA, text: "Frist" }),
      messageEvent({ id: 2, resourceId: "m-1", at: at + 1000, author: ANNA, text: "First", method: "UPDATE" }),
      messageEvent({ id: 3, resourceId: "m-2", at: at + 2000, text: "Gone soon" }),
    ]
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))).code).toBe(0)
    expect((await listed(profile)).map(({ text }) => text)).toEqual(expect.arrayContaining(["First", "Gone soon"]))
    profile.later(2 * HOUR)
    changes.push(messageEvent({ id: 4, resourceId: "m-2", at: profile.at() - 1000, method: "DELETE" }))
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))).code).toBe(0)
    expect(await liveIds(profile.env)).toEqual(["linkedin-live:m-1"])
    profile.later(2 * HOUR)
    changes.push(
      messageEvent({
        id: 5,
        resourceId: "m-2",
        at: profile.at() - 1000,
        text: "Gone soon",
        status: "SUCCESSFUL_REPLAY",
      }),
    )
    const replay = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))
    expect(item(replay).changes).toMatchObject({ skipped: { finished: 1 } })
    expect(await liveIds(profile.env)).toEqual(["linkedin-live:m-1"])
  })

  it("a failure and its replay are one message; an unprocessed field, another resource or an unknown edit write nothing", async () => {
    const profile = await signedInProfile()
    const at = profile.at() - 3 * HOUR
    const changes: ChangeEvent[] = [
      messageEvent({ id: 1, resourceId: "m-1", at, author: ANNA, text: "Once", status: "FAILURE", activityId: "a" }),
      messageEvent({
        id: 2,
        resourceId: "m-1",
        at,
        processedAt: at + 5000,
        author: ANNA,
        text: "Once",
        activityId: "a",
      }),
      messageEvent({ id: 3, resourceId: "m-2", at: at + 10, author: ANNA, text: "Unable_to_process_this_field." }),
      { ...messageEvent({ id: 4, resourceId: "inv-1", at: at + 20, text: "x" }), resourceName: "invitations" },
      messageEvent({ id: 5, resourceId: "m-old", at: at + 30, text: "Edited old", method: "UPDATE" }),
    ]
    const ran = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))
    expect(item(ran).changes).toMatchObject({ written: { created: 1 }, skipped: { unreadable: 1, other: 1, edits: 1 } })
    expect(await liveIds(profile.env)).toEqual(["linkedin-live:m-1"])
  })

  it("a changelog LinkedIn refuses is reported, and the snapshot part still runs", async () => {
    for (const status of [429, 401]) {
      const profile = await signedInProfile()
      const service = fakeLinkedIn({ pages: snapshotWith(OLD), changesFailWith: status })
      const ran = await sync(profile, service)
      expect(ran.code, ran.err).toBe(0)
      expect(ran.json()).toMatchObject({
        item: { changes: null, snapshot: "read", state: "complete" },
        meta: { complete: false, issues: [expect.objectContaining({ source: "/changes" })] },
      })
      expect(calls(service, SNAPSHOT_PATH).length).toBeGreaterThan(0)
    }
  })
})

describe("one message, two sources", () => {
  it("the snapshot's copy replaces the fresh record, ties the URN to its person, and names the rest", async () => {
    const profile = await signedInProfile()
    const sent = profile.at() - 2 * HOUR
    const changes = [
      messageEvent({ id: 1, resourceId: "m-1", at: sent, author: ANNA, text: "Fresh  from\nAnna" }),
      messageEvent({ id: 2, resourceId: "m-2", at: profile.at() - HOUR, author: ANNA, text: "Not yet copied" }),
    ]
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))).code).toBe(0)
    expect((await listed(profile)).filter(({ sender_name }) => sender_name === "LinkedIn member #1")).toHaveLength(2)

    profile.later(DAY)
    const copied = [...OLD, row("Anna Testova", "acme-test-person-1", "Fresh from Anna", dateOf(sent + 30_000))]
    const ran = await sync(profile, fakeLinkedIn({ pages: snapshotWith(copied), changes }))
    expect(ran.code, ran.err).toBe(0)
    expect(item(ran).replaced).toEqual({ replaced: 1, named: 1, waiting: 1, refused: 0 })
    const messages = await listed(profile)
    expect(messages.filter(({ text }) => String(text).startsWith("Fresh"))).toHaveLength(1)
    expect(messages.find(({ text }) => text === "Not yet copied")?.sender_name).toBe("Anna Testova")
    expect(messages.some(({ sender_name }) => sender_name === "LinkedIn member #1")).toBe(false)
    const people = (await records(profile.env)).filter(({ type, deletedAt }) => type === "person" && !deletedAt)
    expect(people.some(({ externalId }) => externalId.startsWith("linkedin-member:"))).toBe(false)
  })

  it("an inbound message in a thread of one other person names that person after the next round", async () => {
    const profile = await signedInProfile()
    const changes = [messageEvent({ id: 1, at: profile.at() - HOUR, author: CARA, thread: PAIR, text: "Just us" })]
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))).code).toBe(0)
    profile.later(DAY)
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))).code).toBe(0)
    const pair = await listed(profile, PAIR)
    expect(pair.find(({ text }) => text === "Just us")?.sender_name).toBe("Anna Testova")
  })

  it("two identical texts pair with two snapshot rows, never one", async () => {
    const profile = await signedInProfile()
    const sent = profile.at() - 2 * HOUR
    const changes = [
      messageEvent({ id: 1, resourceId: "m-1", at: sent, text: "Thanks!" }),
      messageEvent({ id: 2, resourceId: "m-2", at: sent + 60_000, text: "Thanks!" }),
    ]
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))).code).toBe(0)
    profile.later(DAY)
    const once = [...OLD, row("Test Owner", "acme-test-owner", "Thanks!", dateOf(sent))]
    const ran = await sync(profile, fakeLinkedIn({ pages: snapshotWith(once), changes }))
    expect(item(ran).replaced).toMatchObject({ replaced: 1, waiting: 1 })
    expect((await listed(profile)).filter(({ text }) => text === "Thanks!")).toHaveLength(2)
  })

  it("a fresh message the snapshot already holds is not written again", async () => {
    const profile = await signedInProfile()
    const sent = Date.parse("2026-01-04T11:00:00Z")
    const changes = [messageEvent({ id: 1, at: sent + 20_000, author: BEN, text: "A job at Acme Test?" })]
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))).code).toBe(0)
    profile.later(2 * HOUR)
    const ran = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))
    expect(item(ran).changes).toMatchObject({ known: 1, written: { created: 0 } })
    expect(await liveIds(profile.env)).toEqual([])
  })
})

describe("the snapshot round and deletions", () => {
  it("a new round starts at most once a day; --rescan starts one now", async () => {
    const profile = await signedInProfile()
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))).code).toBe(0)
    profile.later(2 * HOUR)
    const soon = fakeLinkedIn({ pages: snapshotWith(OLD) })
    const skipped = await sync(profile, soon)
    expect(skipped.code, skipped.err).toBe(0)
    expect(item(skipped)).toMatchObject({ snapshot: "skipped", state: "complete", receipt: null })
    expect(skipped.json()).not.toHaveProperty("next")
    expect(calls(soon, SNAPSHOT_PATH)).toEqual([])
    const forced = fakeLinkedIn({ pages: snapshotWith(OLD) })
    expect(item(await sync(profile, forced, "--rescan"))).toMatchObject({ snapshot: "read" })
    expect(calls(forced, SNAPSHOT_PATH).length).toBeGreaterThan(0)
  })

  it("deletions wait for two whole rounds that agree; then what LinkedIn no longer lists goes, fresh records stay", async () => {
    const profile = await signedInProfile()
    const changes = [messageEvent({ id: 1, at: profile.at() - HOUR, author: ANNA, text: "Fresh stays" })]
    const first = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), changes }))
    expect(item(first)).toMatchObject({ deletions: { checked: false, held: "first-round" }, receipt: { sweep: null } })

    profile.later(DAY)
    const second = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))
    expect(item(second)).toMatchObject({ deletions: { checked: true, held: null }, receipt: { sweep: { deleted: 0 } } })

    const fewer = OLD.slice(1)
    profile.later(DAY)
    const shrank = await sync(profile, fakeLinkedIn({ pages: snapshotWith(fewer) }))
    expect(item(shrank)).toMatchObject({
      deletions: { held: "rows-missing", missing: { INBOX: 1 } },
      receipt: { deleted: 0 },
    })
    expect((await listed(profile)).map(({ text }) => text)).toContain("Hello from the fake")

    profile.later(DAY)
    const agreed = await sync(profile, fakeLinkedIn({ pages: snapshotWith(fewer) }), "--allow-deletions", "5")
    expect(item(agreed)).toMatchObject({ deletions: { checked: true }, receipt: { sweep: { deleted: 1 } } })
    expect((await listed(profile)).map(({ text }) => text)).not.toContain("Hello from the fake")
    expect(await liveIds(profile.env)).toHaveLength(1)
  })

  it("a round that lost an old row while it gained new ones still holds deletions", async () => {
    const profile = await signedInProfile()
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))).code).toBe(0)
    profile.later(DAY)
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))).code).toBe(0)

    profile.later(DAY)
    const grown = [
      ...OLD.slice(1),
      row("Ben Sample", "acme-test-person-2", "New one", dateOf(profile.at())),
      row("Ben Sample", "acme-test-person-2", "New two", dateOf(profile.at())),
    ]
    const cut = await sync(profile, fakeLinkedIn({ pages: snapshotWith(grown) }))
    expect(item(cut)).toMatchObject({
      deletions: { checked: false, held: "rows-missing", missing: { INBOX: 1 } },
      receipt: { deleted: 0, sweep: null },
    })
    expect((await listed(profile)).map(({ text }) => text)).toContain("Hello from the fake")
  })

  it("an unsteady, restarted or unfinished round never lets deletions through", async () => {
    const profile = await signedInProfile()
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))).code).toBe(0)
    profile.later(DAY)
    expect((await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }))).code).toBe(0)

    profile.later(DAY)
    const unsteady = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD), total: 9 }))
    expect(item(unsteady)).toMatchObject({ deletions: { checked: false, held: "not-whole" }, receipt: { sweep: null } })

    profile.later(DAY)
    const partial = await sync(profile, fakeLinkedIn({ pages: snapshotWith(OLD) }), "--max-pages", "1")
    expect(item(partial)).toMatchObject({ state: "partial", deletions: null })
    const shifted = snapshotWith([row("Ben Sample", "acme-test-person-2", "New first", dateOf(profile.at())), ...OLD])
    const restarted = await sync(profile, fakeLinkedIn({ pages: [shifted[1] as SnapshotPage, ...shifted.slice(1)] }))
    expect(item(restarted)).toMatchObject({ restarted: true, deletions: { checked: false, held: "not-whole" } })
  })
})

describe("the messages permission key", () => {
  const denied = async (words: string[]) => {
    const profile = await signedInProfile()
    const set = await runCli(["personal", "config", "set", "permissions.messages", "deny", "--json"], profile)
    expect(set.code, set.err).toBe(0)
    const service = fakeLinkedIn()
    const ran = await runCli(["personal", ...words, "--json"], { ...profile, service })
    return { ran, service }
  }

  it.each([
    [["chats", "list"]],
    [["chats", "show", "2-fake-conversation-1"]],
    [["messages", "list", "2-fake-conversation-1"]],
    [["search", "messages", "hello"]],
    [["sync"]],
    [["sync", "--dry-run"]],
    [["api", "member-change-logs"]],
    [["api", "member-snapshot-data", "--domain", "INBOX"]],
  ])("deny messages stops %j before LinkedIn or the store is reached", async (words) => {
    const { ran, service } = await denied(words)
    expect(ran.code).not.toBe(0)
    expect(ran.json()).toMatchObject({ error: { code: "permission_error" } })
    expect(service.calls).toEqual([])
  })

  it.each([
    [["chats", "list"]],
    [["chats", "show", "2-fake-conversation-1"]],
    [["sync"]],
    [["api", "member-change-logs"]],
    [["api", "member-snapshot-data", "--domain", "INBOX"]],
  ])("a read that also checks messages names the key and the owner's fix: %j", async (words) => {
    const { ran } = await denied(words)
    const { message } = (ran.json() as { error: { message: string } }).error
    expect(message).toMatch(/^profile personal denies messages \(permissions\.messages is deny, from the config file\)/)
    expect(message).toContain("to allow it: lnkd personal config set permissions.messages allow")
  })

  it("deny messages leaves the member read alone", async () => {
    const { ran } = await denied(["api", "member-authorizations"])
    expect(ran.code, ran.err).toBe(0)
  })

  it("over MCP, messages=deny lists the message reads as unavailable and refuses them before any request", async () => {
    const service = fakeLinkedIn()
    const options: RunOptions & ServiceEnvironment = { tty: false, keyring: signedIn(), fetch: service.fetch }
    const mcp = await mcpOverStdio((streams) =>
      run(["personal", "mcp", "serve", "--permission", "messages=deny"], { ...options, ...streams }),
    )
    try {
      for (const command of [
        "chats list",
        "chats show",
        "sync",
        "api member-change-logs",
        "api member-snapshot-data",
      ]) {
        const found = await mcp.call("lnkd_tools_search", { query: command })
        expect(found.body, command).toMatchObject({
          items: expect.arrayContaining([
            expect.objectContaining({ command, availability: expect.objectContaining({ available: false }) }),
          ]),
        })
      }
      for (const command of ["chats list", "sync", "api member-change-logs"]) {
        const refused = await mcp.call("lnkd_read", { command })
        expect(refused.isError, command).toBe(true)
        expect(JSON.stringify(refused.body), command).toContain("permission_error")
        expect(JSON.stringify(refused.body), command).toContain("permissions.messages allow")
      }
      expect(service.calls).toEqual([])
    } finally {
      expect(await mcp.close()).toBe(0)
    }
  })
})

import {
  type AccountKey,
  type EnvelopeRecord,
  type IngestReceipt,
  ingest,
  type MessageStore,
  type ServiceApiCall,
} from "@wirecat/cli-core"
import * as v from "valibot"
import { type MessageChange, messageChangesOf, readChanges } from "./linkedin/changes.js"
import { PROVIDER } from "./provider.js"

/** Where lnkd keeps the changelog's cursor, the people it has tied to a profile and the messages it has finished. */
const KEY = "changes"
/** A message the changelog brought, until the snapshot brings the same one. */
export const LIVE = "linkedin-live:"
/** A person lnkd cannot yet tie to a profile page, shown as «LinkedIn member #n». */
const MEMBER = "linkedin-member:"
const HOUR = 3_600_000
/** LinkedIn's changelog reaches 28 days back, so a finished message cannot come again after that. */
const REACH = 28 * 24 * HOUR
/** LinkedIn asks for one changelog read an hour per member. */
export const CHANGES_EVERY = HOUR
/**
 * How far the snapshot's DATE may be from the changelog's `capturedAt` for one message. LinkedIn advises `capturedAt`
 * as the event's time; in the owner's probe the six fresh messages lay 0 to 1 s from their snapshot rows (FIND-3004),
 * so ten minutes is ample.
 */
const TWIN_MS = 10 * 60_000
/** A fresh message older than this before a whole round is one the twin rule failed or LinkedIn kept out. */
export const UNMATCHED_AFTER = 48 * HOUR

const count = v.pipe(v.number(), v.integer(), v.minValue(0))

const STATE = v.object({
  /** The latest `processedAt` read, LinkedIn's inclusive `startTime` for the next read. */
  cursor: v.optional(count),
  /** The events at the cursor's instant, which the next read brings again. */
  at_cursor: v.optional(v.array(v.string()), []),
  read_at: v.optional(v.string()),
  /** The oldest change the copy can hold: 28 days before the first read. */
  since: v.optional(v.string()),
  /** Messages replaced by their snapshot twin or deleted, so a late event cannot bring them back. */
  finished: v.optional(v.record(v.string(), v.object({ at: count, twin: v.optional(v.string()) })), {}),
  /** A person URN and the profile page the snapshot names them by. */
  people: v.optional(v.record(v.string(), v.string()), {}),
  /** The number of «LinkedIn member #n», one per URN, never given to another. */
  numbers: v.optional(v.record(v.string(), count), {}),
  /** URNs seen with two profile pages: never tied again. */
  conflicts: v.optional(v.array(v.string()), []),
  /** The last read stopped before the changelog's end, so the next one goes on without waiting its hour. */
  more: v.optional(v.boolean()),
  /** When a change was last refused or out of reach, until a snapshot round late enough to hold it. */
  gap: v.optional(v.string()),
  /** The last round named no owner, so its directions cannot pair twins. */
  no_owner: v.optional(v.boolean()),
})
type State = v.InferOutput<typeof STATE>

const keyOf = (account: string): AccountKey => ({ provider: PROVIDER.name, account })

const fresh = (): State => v.parse(STATE, {})

export const changesStateOf = async (store: Pick<MessageStore, "sync">, account: string): Promise<State> => {
  const saved = (await store.sync.syncState(keyOf(account), KEY))?.value
  if (saved === undefined) return fresh()
  try {
    const parsed = v.safeParse(STATE, JSON.parse(saved))
    return parsed.success ? parsed.output : fresh()
  } catch {
    return fresh()
  }
}

const saveState = (store: Pick<MessageStore, "sync">, account: string, state: State) =>
  store.sync.setSyncState(keyOf(account), KEY, JSON.stringify(state))

type Store = Pick<MessageStore, "sync" | "records">
type SourceRecord = Awaited<ReturnType<MessageStore["records"]["list"]>>["items"][number]

const everyRecord = async (store: Store, account: string, type: string) => {
  const records: SourceRecord[] = []
  for (let offset = 0; ; offset += 500) {
    const page = await store.records.list({
      provider: PROVIDER.name,
      account,
      type,
      deleted: false,
      limit: 500,
      offset,
    })
    for (const record of page.items) records.push(record)
    if (!page.hasMore) return records
  }
}

const fold = (text: string) => text.replace(/\s+/g, " ").trim()

interface Stored {
  externalId: string
  thread: string
  direction: string
  body: string
  at: number
  sender: string | undefined
  people: string[]
  author: string | undefined
}

const storedOf = (record: SourceRecord): Stored | undefined => {
  const { thread, direction, body, sent_at: sentAt, author_urn: author } = record.fields
  const at = typeof sentAt === "string" ? Date.parse(sentAt) : Number.NaN
  if (typeof thread !== "string" || typeof direction !== "string" || Number.isNaN(at)) return undefined
  const sender = record.relations.find(({ role }) => role === "sender")?.externalId ?? undefined
  return {
    externalId: record.externalId,
    thread,
    direction,
    body: typeof body === "string" ? fold(body) : "",
    at,
    sender,
    people: record.relations.flatMap(({ externalId }) => (externalId ? [externalId] : [])),
    author: typeof author === "string" ? author : undefined,
  }
}

/** The store's LinkedIn messages: the snapshot's, the changelog's, and the people a message can name. */
const copyOf = async (store: Store, account: string) => {
  const snapshot: Stored[] = []
  const live = new Map<string, Stored & { record: SourceRecord }>()
  for (const record of await everyRecord(store, account, "message")) {
    const stored = storedOf(record)
    if (stored === undefined) continue
    if (record.externalId.startsWith(LIVE)) live.set(record.externalId.slice(LIVE.length), { ...stored, record })
    else snapshot.push(stored)
  }
  const persons = new Set((await everyRecord(store, account, "person")).map(({ externalId }) => externalId))
  return { snapshot, live, persons }
}

/**
 * The twin rule: the snapshot message of the same thread and direction, the same text after whitespace folding, and
 * a DATE within TWIN_MS, nearest first. Each snapshot message pairs once, so two identical texts need two rows.
 */
const twinsOver = (snapshot: readonly Stored[], used: Set<string>) => {
  const byThread = new Map<string, Stored[]>()
  for (const one of snapshot) byThread.set(one.thread, [...(byThread.get(one.thread) ?? []), one])
  return (live: { thread: string; direction: string; body: string; at: number }): Stored | undefined => {
    let best: Stored | undefined
    for (const one of byThread.get(live.thread) ?? []) {
      if (used.has(one.externalId) || one.direction !== live.direction || one.body !== fold(live.body)) continue
      const apart = Math.abs(one.at - live.at)
      if (apart <= TWIN_MS && (best === undefined || apart < Math.abs(best.at - live.at))) best = one
    }
    if (best) used.add(best.externalId)
    return best
  }
}

/** The one other person a thread of the snapshot names, when there is exactly one. */
const onlyOtherOf = (snapshot: readonly Stored[]) => {
  const people = new Map<string, Set<string>>()
  for (const one of snapshot) {
    const held = people.get(one.thread) ?? new Set<string>()
    for (const person of one.people) held.add(person)
    people.set(one.thread, held)
  }
  return (thread: string) => {
    const held = people.get(thread)
    return held?.size === 1 ? [...held][0] : undefined
  }
}

/** A URN tied to a second profile page is no longer tied: a wrong name is worse than a number (RISK-2356). */
const learn = (state: State, urn: string, url: string | undefined) => {
  if (url === undefined || urn === "" || state.conflicts.includes(urn)) return
  const held = state.people[urn]
  if (held === undefined) state.people[urn] = url
  else if (held !== url) {
    delete state.people[urn]
    state.conflicts.push(urn)
  }
}

const numberOf = (state: State, urn: string) => {
  const held = state.numbers[urn]
  if (held !== undefined) return held
  const next = Object.values(state.numbers).reduce((most, one) => Math.max(most, one), 0) + 1
  state.numbers[urn] = next
  return next
}

export const memberName = (number: number) => `LinkedIn member #${number}`

const placeholderOf = (state: State, urn: string): EnvelopeRecord => ({
  key: `person:${MEMBER}${urn}`,
  type: "person",
  external_id: `${MEMBER}${urn}`,
  operation: "upsert",
  fields: { name: memberName(numberOf(state, urn)) },
})

interface LiveMessage {
  resourceId: string
  thread: string
  outgoing: boolean
  author: string
  body: string
  at: number
}

/**
 * The record of a fresh message. Its sender is the person the snapshot names, once lnkd has tied the URN to a profile
 * page; until then a person record «LinkedIn member #n», since cli-core names a sender only through a person.
 */
const liveRecord = (
  state: State,
  persons: ReadonlySet<string>,
  message: LiveMessage,
  placeholders: Map<string, EnvelopeRecord>,
): EnvelopeRecord => {
  const url = state.people[message.author]
  let sender: string | undefined
  if (!message.outgoing) {
    if (url !== undefined && persons.has(url)) sender = url
    else {
      const placeholder = placeholderOf(state, message.author)
      placeholders.set(placeholder.external_id, placeholder)
      sender = placeholder.external_id
    }
  }
  return {
    key: `message:${LIVE}${message.resourceId}`,
    type: "message",
    external_id: `${LIVE}${message.resourceId}`,
    operation: "upsert",
    fields: {
      kind: "linkedin",
      direction: message.outgoing ? "out" : "in",
      thread: message.thread,
      body: message.body,
      sent_at: new Date(message.at).toISOString(),
      author_urn: message.author,
    },
    ...(sender ? { relations: [{ role: "sender", type: "person", external_id: sender }] } : {}),
  }
}

const deleted = (type: string, externalId: string): EnvelopeRecord => ({
  key: `${type}:${externalId}`,
  type,
  external_id: externalId,
  operation: "delete",
})

const write = async (store: Store, account: string, batchId: string, records: EnvelopeRecord[]) =>
  records.length === 0
    ? undefined
    : await ingest(
        store,
        { schema_version: 1, source: { provider: PROVIDER.name, account, batch_id: batchId }, records },
        { account },
      )

const liveOf = (stored: Stored & { record: SourceRecord }, resourceId: string): LiveMessage => ({
  resourceId,
  thread: stored.thread,
  outgoing: stored.direction === "out",
  author: stored.author ?? "",
  body: String(stored.record.fields.body ?? ""),
  at: stored.at,
})

export interface ChangesReport {
  state: "read" | "skipped"
  /** When the next read may run: LinkedIn asks for one an hour. */
  next_read_at: string
  /** The oldest change the copy can hold. */
  since: string | null
  events: number
  written: { created: number; updated: number; deleted: number }
  /** Message events the snapshot already holds, which wrote nothing. */
  known: number
  skipped: { other: number; failed: number; unreadable: number; finished: number; edits: number }
  /** The read stopped at its page bound or its time; the next one goes on. */
  more: boolean
  /** More events than LinkedIn's largest page share one instant, so the read cannot pass them (`changes.stuck`). */
  stuck: boolean
  refused: number
  /** The copy may lack a change that a read refused or could not reach: no later snapshot round proves it came. */
  gap: boolean
}

const skipped = (state: State, now: number): ChangesReport => ({
  state: "skipped",
  next_read_at: new Date(state.read_at === undefined ? now : Date.parse(state.read_at) + CHANGES_EVERY).toISOString(),
  since: state.since ?? null,
  events: 0,
  written: { created: 0, updated: 0, deleted: 0 },
  known: 0,
  skipped: { other: 0, failed: 0, unreadable: 0, finished: 0, edits: 0 },
  more: false,
  stuck: false,
  refused: 0,
  gap: state.gap !== undefined,
})

/**
 * One read of LinkedIn's Member Changelog, at most once an hour: each fresh message becomes a record of its own
 * (`linkedin-live:<resourceId>`) in its snapshot thread, unless the snapshot already holds it. An edit replaces the
 * text of a message lnkd holds, a delete removes it; an edit of a message only the snapshot holds waits for the
 * snapshot. The cursor moves only once the records are written.
 */
export const syncChanges = async ({
  call,
  store,
  account,
  now,
  stop,
}: {
  call: ServiceApiCall
  store: Store
  account: string
  now: Date
  /** Whether the run has no time for one more page: what was read is saved, and the next run goes on from there. */
  stop?: () => boolean
}): Promise<ChangesReport> => {
  const state = await changesStateOf(store, account)
  const at = now.getTime()
  if (!state.more && state.read_at !== undefined && at - Date.parse(state.read_at) < CHANGES_EVERY)
    return skipped(state, at)
  const read = await readChanges(call, {
    startTime: state.cursor ?? 0,
    seen: new Set(state.at_cursor),
    ...(stop ? { stop } : {}),
  })
  const { changes, other, failed, unreadable } = messageChangesOf(read.events)
  const report: ChangesReport = {
    ...skipped(state, at),
    state: "read",
    next_read_at: new Date(at + CHANGES_EVERY).toISOString(),
    events: read.events.length,
    more: read.more,
    stuck: read.stuckAt !== undefined,
  }
  report.skipped = { other, failed, unreadable: unreadable + read.unreadable, finished: 0, edits: 0 }

  const copy = changes.length > 0 ? await copyOf(store, account) : undefined
  const pending = new Map<string, LiveMessage>()
  const deletes = new Set<string>()
  const used = new Set(Object.values(state.finished).flatMap(({ twin }) => (twin ? [twin] : [])))
  const twinOf = twinsOver(copy?.snapshot ?? [], used)
  const finish = (resourceId: string, twin?: string) => {
    state.finished[resourceId] = { at, ...(twin ? { twin } : {}) }
  }
  for (const change of changes as MessageChange[]) {
    const { resourceId } = change
    if (state.finished[resourceId]) {
      report.skipped.finished++
      continue
    }
    const stored = copy?.live.get(resourceId)
    const held =
      pending.get(resourceId) ?? (stored && !deletes.has(resourceId) ? liveOf(stored, resourceId) : undefined)
    if (change.method === "DELETE") {
      pending.delete(resourceId)
      if (stored) deletes.add(resourceId)
      finish(resourceId)
      continue
    }
    if (change.method === "UPDATE" && held === undefined) {
      report.skipped.edits++
      continue
    }
    const message: LiveMessage = {
      resourceId,
      thread: held?.thread ?? (change.thread as string),
      outgoing: held?.outgoing ?? change.outgoing,
      author: held?.author ?? change.author,
      body: change.text as string,
      at: held?.at ?? change.at,
    }
    if (held === undefined) {
      const twin = state.no_owner ? undefined : twinOf({ ...message, direction: message.outgoing ? "out" : "in" })
      if (twin) {
        if (!message.outgoing) learn(state, message.author, twin.sender)
        finish(resourceId, twin.externalId)
        report.known++
        continue
      }
    }
    pending.set(resourceId, message)
    deletes.delete(resourceId)
  }

  const placeholders = new Map<string, EnvelopeRecord>()
  const upserts = [...pending.values()].map((message) =>
    liveRecord(state, copy?.persons ?? new Set(), message, placeholders),
  )
  const receipt = await write(store, account, `lnkd-changes-${now.toISOString()}`, [
    ...placeholders.values(),
    ...upserts,
    ...[...deletes].map((resourceId) => deleted("message", `${LIVE}${resourceId}`)),
  ])
  report.written = {
    created: receipt ? Math.max(0, receipt.created - placeholders.size) : 0,
    updated: receipt?.updated ?? 0,
    deleted: receipt?.deleted ?? 0,
  }
  report.refused = receipt?.refused ?? 0
  // The cursor still moves past a refused change: one bad record would otherwise stop every later one.
  if (report.refused > 0 || report.stuck) state.gap = now.toISOString()
  report.gap = state.gap !== undefined
  state.more = read.more
  if (read.more) report.next_read_at = now.toISOString()

  const latest = read.events.reduce((most, { processedAt }) => Math.max(most, processedAt), state.cursor ?? 0)
  const atLatest = read.events.filter(({ processedAt }) => processedAt === latest).map(({ id }) => id)
  state.at_cursor = latest === state.cursor ? [...new Set([...state.at_cursor, ...atLatest])] : atLatest
  state.cursor = latest
  if (read.stuckAt !== undefined && read.stuckAt >= latest) {
    // Otherwise every read for 28 days stops at the same instant; the snapshot brings its unread messages.
    state.cursor = read.stuckAt + 1
    state.at_cursor = []
  }
  state.read_at = now.toISOString()
  state.since ??= new Date(at - REACH).toISOString()
  report.since = state.since
  for (const [resourceId, { at: when }] of Object.entries(state.finished))
    if (at - when > REACH) delete state.finished[resourceId]
  await saveState(store, account, state)
  return report
}

export interface ReconcileReport {
  /** Fresh messages the snapshot now holds: their own records were deleted. */
  replaced: number
  /** Fresh messages whose sender lnkd tied to a profile page in this round. */
  named: number
  /** Fresh messages still waiting for the snapshot. */
  waiting: number
  refused: number
}

/**
 * Each fresh message whose twin the snapshot now holds is deleted, so one message is one record. Twins and threads of
 * one other person tie URNs to profile pages; each fresh message then names the person its URN is tied to, or its
 * «LinkedIn member #n» when the tie is gone (a conflict); a «LinkedIn member #n» no fresh message names is deleted.
 * Local only, so every sync runs it. `noOwner` comes with a round and holds until the next: a round that found no
 * owner reads every message as incoming, so it replaces nothing.
 */
export const reconcile = async ({
  store,
  account,
  batch,
  noOwner,
  wholeRoundStartedAt,
  now,
}: {
  store: Store
  account: string
  batch: string
  noOwner?: boolean
  /** Set when a round just ended whole. */
  wholeRoundStartedAt?: string
  now: Date
}): Promise<ReconcileReport> => {
  const state = await changesStateOf(store, account)
  if (noOwner !== undefined) state.no_owner = noOwner
  // The snapshot lags by days, as for a fresh message: a round soon after the loss may lack the change too.
  if (
    state.gap !== undefined &&
    wholeRoundStartedAt !== undefined &&
    Date.parse(wholeRoundStartedAt) - Date.parse(state.gap) >= UNMATCHED_AFTER
  )
    delete state.gap
  const copy = await copyOf(store, account)
  const at = now.getTime()
  const used = new Set(Object.values(state.finished).flatMap(({ twin }) => (twin ? [twin] : [])))
  const twinOf = twinsOver(copy.snapshot, used)
  const records: EnvelopeRecord[] = []
  const remaining = new Map<string, LiveMessage>()
  let replaced = 0
  for (const [resourceId, stored] of [...copy.live].sort(([, a], [, b]) => a.at - b.at)) {
    const message = liveOf(stored, resourceId)
    const twin = state.no_owner ? undefined : twinOf({ ...message, direction: stored.direction })
    if (twin) {
      if (!message.outgoing) learn(state, message.author, twin.sender)
      state.finished[resourceId] = { at, twin: twin.externalId }
      records.push(deleted("message", stored.externalId))
      replaced++
    } else remaining.set(resourceId, message)
  }
  const onlyOther = onlyOtherOf(copy.snapshot)
  for (const message of remaining.values())
    if (!message.outgoing && state.people[message.author] === undefined)
      learn(state, message.author, onlyOther(message.thread))

  let named = 0
  const placeholders = new Map<string, EnvelopeRecord>()
  const rewritten: EnvelopeRecord[] = []
  for (const [resourceId, message] of remaining) {
    if (message.outgoing) continue
    const record = liveRecord(state, copy.persons, message, placeholders)
    const sender = record.relations?.[0]?.external_id
    if (sender === copy.live.get(resourceId)?.sender) continue
    rewritten.push(record)
    if (!sender?.startsWith(MEMBER)) named++
  }
  const unknown = new Set(
    [...remaining.values()]
      .filter((message) => !message.outgoing && !copy.persons.has(state.people[message.author] ?? ""))
      .map((message) => message.author),
  )
  const unused = [...copy.persons]
    .filter((person) => person.startsWith(MEMBER) && !unknown.has(person.slice(MEMBER.length)))
    .map((person) => deleted("person", person))

  // People first, so a message never points at one not yet written; a placeholder goes once nothing points at it.
  const receipt: IngestReceipt | undefined = await write(store, account, `lnkd-replace-${batch}`, [
    ...[...placeholders.values()].filter((one) => !copy.persons.has(one.external_id)),
    ...records,
    ...rewritten,
    ...unused,
  ])
  await saveState(store, account, state)
  return { replaced, named, waiting: remaining.size, refused: receipt?.refused ?? 0 }
}

/** Fresh messages in the store, and those a whole round should have replaced by now. */
export const liveCounts = async (store: Store, account: string, wholeRoundStartedAt: string | undefined) => {
  const live = [...(await copyOf(store, account)).live.values()]
  const before = wholeRoundStartedAt === undefined ? undefined : Date.parse(wholeRoundStartedAt) - UNMATCHED_AFTER
  return { live: live.length, unmatched: before === undefined ? 0 : live.filter(({ at }) => at < before).length }
}

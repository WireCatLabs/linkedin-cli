import { CliError } from "@wirecat/cli-base"
import type { ServiceApiCall } from "@wirecat/cli-core"
import { isRecord } from "./http.js"

// LinkedIn advises 10 events a page (https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-changelog-api).
const PAGE = 10
/** The same page's upper limit: past it LinkedIn answers 400. */
const MAX_PAGE = 50
/** A bound on one read, so a changelog that keeps answering cannot hold a sync: the rest waits for the next read. */
export const MAX_CHANGE_PAGES = 30

/** What LinkedIn writes in a field, or as a whole event, that it failed to process. */
const UNPROCESSED = "Unable_to_process_this_field."

/** One changelog event, as much of it as lnkd uses. */
export interface ChangeEvent {
  id: string
  processedAt: number
  capturedAt: number
  /** The member, or the other person of an inbound message. */
  actor: string
  owner: string
  resourceName: string
  resourceId: string
  method: string
  activityId: string | undefined
  status: string | undefined
  activity: Record<string, unknown>
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined)
const instant = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined)

const eventOf = (raw: unknown): ChangeEvent | undefined => {
  if (!isRecord(raw)) return undefined
  const id = typeof raw.id === "number" ? String(raw.id) : text(raw.id)
  const processedAt = instant(raw.processedAt)
  const resourceId = text(raw.resourceId)
  if (id === undefined || processedAt === undefined || resourceId === undefined) return undefined
  return {
    id,
    processedAt,
    capturedAt: instant(raw.capturedAt) ?? processedAt,
    actor: text(raw.actor) ?? "",
    owner: text(raw.owner) ?? "",
    resourceName: text(raw.resourceName) ?? "",
    resourceId,
    method: text(raw.method) ?? "",
    activityId: text(raw.activityId),
    status: text(raw.activityStatus),
    activity: isRecord(raw.activity) ? raw.activity : {},
  }
}

export interface ChangesRead {
  events: ChangeEvent[]
  /** Elements that were not an event lnkd can place (no id, time or resource): counted, never written. */
  unreadable: number
  /** The read stopped at MAX_CHANGE_PAGES, or because `stop` said so, with more to come. */
  more: boolean
  /** More events than LinkedIn's largest page share this instant: paging by time cannot pass them. */
  stuckAt: number | undefined
}

/**
 * The changelog from `startTime` on. LinkedIn's `startTime` is inclusive, so the events at that instant come again:
 * `seen` names them, and a page with nothing unseen ends the read. LinkedIn documents no other paging.
 */
export const readChanges = async (
  call: ServiceApiCall,
  { startTime, seen, stop = () => false }: { startTime: number; seen: ReadonlySet<string>; stop?: () => boolean },
): Promise<ChangesRead> => {
  const known = new Set(seen)
  const events: ChangeEvent[] = []
  let unreadable = 0
  let from = startTime
  let size = PAGE
  for (let page = 0; page < MAX_CHANGE_PAGES; page++) {
    if (stop()) return { events, unreadable, more: true, stuckAt: undefined }
    const answer = await call("memberChangeLogs", {
      path: {},
      query: { q: "memberAndApplication", count: String(size), startTime: String(from) },
      headers: {},
      fields: {},
    })
    const elements = isRecord(answer) && Array.isArray(answer.elements) ? answer.elements : undefined
    if (elements === undefined)
      throw new CliError("invalid_response", "LinkedIn's changelog answered no list of events", {
        reason: "changes.unreadable",
      })
    let fresh = 0
    for (const raw of elements) {
      const event = eventOf(raw)
      if (event === undefined) {
        unreadable++
        continue
      }
      from = Math.max(from, event.processedAt)
      if (known.has(event.id)) continue
      known.add(event.id)
      events.push(event)
      fresh++
    }
    if (elements.length < size) return { events, unreadable, more: false, stuckAt: undefined }
    if (fresh === 0) {
      // A full page of events already read: more than a page share the cursor's instant, and paging by time alone
      // cannot pass them. LinkedIn's largest page is the one way through; past it the read is stuck.
      if (size === MAX_PAGE) return { events, unreadable, more: true, stuckAt: from }
      size = MAX_PAGE
    }
  }
  return { events, unreadable, more: true, stuckAt: undefined }
}

/** A message event's content as lnkd stores it, or why it cannot. */
export interface MessageChange {
  resourceId: string
  method: "CREATE" | "UPDATE" | "DELETE"
  /** The member sent it: LinkedIn's `actor` equals the changelog's `owner`. */
  outgoing: boolean
  /** `urn:li:person:…` of the sender. */
  author: string
  /** The snapshot's CONVERSATION ID: the thread URN without its prefix. */
  thread: string | undefined
  text: string | undefined
  at: number
  processedAt: number
}

const THREAD = "urn:li:messagingThread:"

/**
 * Only `messages` events become records. Of one `activityId` (a FAILURE and its SUCCESSFUL_REPLAY) the latest
 * processed wins, and a FAILURE left alone is dropped. `unreadable` counts an event LinkedIn could not process.
 */
export const messageChangesOf = (events: readonly ChangeEvent[]) => {
  const latest = new Map<string, ChangeEvent>()
  for (const event of events) {
    const key = event.activityId ?? `event:${event.id}`
    const held = latest.get(key)
    if (!held || held.processedAt <= event.processedAt) latest.set(key, event)
  }
  const changes: MessageChange[] = []
  let other = 0
  let failed = 0
  let unreadable = 0
  for (const event of [...latest.values()].sort((a, b) => a.processedAt - b.processedAt)) {
    if (event.resourceName !== "messages") {
      other++
      continue
    }
    if (event.status === "FAILURE") {
      failed++
      continue
    }
    const method = event.method === "PARTIAL_UPDATE" ? "UPDATE" : event.method
    if (method !== "CREATE" && method !== "UPDATE" && method !== "DELETE") {
      other++
      continue
    }
    const { activity } = event
    const content = isRecord(activity.content) ? activity.content : {}
    const body = typeof content.fallback === "string" ? content.fallback : undefined
    const threadUrn = text(activity.thread)
    const thread = threadUrn?.startsWith(THREAD) ? threadUrn.slice(THREAD.length) : undefined
    if (method !== "DELETE" && (body === undefined || body.includes(UNPROCESSED) || thread === undefined)) {
      unreadable++
      continue
    }
    changes.push({
      resourceId: event.resourceId,
      method,
      outgoing: event.actor !== "" && event.actor === event.owner,
      author: text(activity.author) ?? event.actor,
      thread,
      text: body,
      at: event.capturedAt,
      processedAt: event.processedAt,
    })
  }
  return { changes, other, failed, unreadable }
}

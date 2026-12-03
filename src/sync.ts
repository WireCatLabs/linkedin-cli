import { CliError, isCliError, resolvePaths } from "@wirecat/cli-base"
import {
  type BudgetStop,
  checkpointPath,
  clearCheckpoint,
  type ImportIssue,
  type IngestReceipt,
  ingestLinkedin,
  type LinkedinSnapshotPage,
  linkedinSnapshotFiles,
  type MessageStore,
  type RunBudget,
  readCheckpoint,
  type ServiceApiCall,
  saveCheckpoint,
} from "@wirecat/cli-core"
import * as v from "valibot"
import { IDENTITY } from "./identity.js"
import { tokenExpired } from "./linkedin/http.js"
import { isPage, readPage } from "./linkedin/snapshot.js"
import { PROVIDER } from "./provider.js"

/** The last round whose every page reached the store: what `status` reports as the last sync. */
export const LAST_ROUND = "snapshot"
const STAGED = (start: number) => `snapshot-page:${start}`
const STAGED_COUNT = "snapshot-pages"
// LinkedIn's end is its "No data found" answer, and `paging.total` may count fewer pages than there are (see readPage);
// the owner's snapshot had 46. A bound keeps a snapshot that never ends from reading forever.
const MAX_PAGES = 400

const EMPTY =
  "LinkedIn answered no snapshot page at all, which is not a member's whole copy; nothing was changed. Try again later"
const NO_ROWS = "LinkedIn's snapshot has pages but no rows, which is not a member's whole copy; nothing was changed"
const INCOMPLETE =
  "LinkedIn's snapshot lost pages this sync had stored, so the copy is not whole; nothing was changed and the next " +
  "run starts the round over"
/** Why a round imported in full still cannot count as LinkedIn's whole copy. */
export const UNSTEADY = "LinkedIn's page count changed during the round or did not match where the pages ended"
const ENDLESS =
  `LinkedIn's snapshot went on past ${MAX_PAGES} pages without its end, so the copy is not whole; nothing was ` +
  "changed and the next run starts the round over"
const BLANK_PAGE =
  "LinkedIn answered a snapshot page with no domain in it instead of its end, so the copy is not whole; nothing was " +
  "changed and the next run starts the round over"

/**
 * Where a round stands: the next page to read, the `total` its first page announced, when that page was read, and
 * whether a later page announced another `total`.
 */
const CURSOR = v.strictObject({
  start: v.pipe(v.number(), v.integer(), v.minValue(0)),
  total: v.pipe(v.number(), v.integer(), v.minValue(1)),
  round: v.string(),
  unsteady: v.optional(v.literal(true)),
})
type Cursor = v.InferOutput<typeof CURSOR>

/** The round's length for progress, or none once the pages outrun what LinkedIn announced (WC-LIFE-14). */
export const lengthOf = ({ start, total }: Cursor) => (start <= total ? total : undefined)

const SYNCED = v.object({
  at: v.string(),
  round: v.optional(v.string()),
  pages: v.number(),
  domains: v.record(v.string(), v.number()),
  /** Imported, but its paging was unsteady, so no sweep may take it for LinkedIn's whole copy. */
  unsteady: v.optional(v.literal(true)),
})
export type Synced = v.InferOutput<typeof SYNCED>

/** A saved value that no longer parses is as if it were never saved: it costs a round, never a failed command. */
const parsed = <T extends v.GenericSchema>(schema: T, text: string | undefined): v.InferOutput<T> | undefined => {
  if (text === undefined) return undefined
  try {
    const result = v.safeParse(schema, JSON.parse(text))
    return result.success ? result.output : undefined
  } catch {
    return undefined
  }
}

export const lastRoundOf = async (store: MessageStore, account: string): Promise<Synced | undefined> =>
  parsed(SYNCED, (await store.sync.syncState({ provider: PROVIDER.name, account }, LAST_ROUND))?.value)

export const checkpointFor = (env: NodeJS.ProcessEnv, profile: string) =>
  checkpointPath(resolvePaths({ appName: IDENTITY.appName, prefix: IDENTITY.envPrefix, env }).state, profile, "sync")

export const roundOf = (checkpoint: string) => {
  const point = readCheckpoint(checkpoint)
  const cursor = v.safeParse(CURSOR, point?.cursor)
  return point && cursor.success ? { cursor: cursor.output, updatedAt: point.updated_at } : undefined
}

export interface SyncReport {
  state: "partial" | "complete"
  stopped?: BudgetStop
  /** Pages of the current round in the store, of `total`; `requests` this run sent for pages. */
  progress: { done: number; total: number | null; requests: number }
  /** When the round's first page was read; `null` once the round is done. */
  round: string | null
  /** The finished round, written into the store as records. */
  synced?: Synced
  receipt?: IngestReceipt & { export: ImportIssue[] }
  /** A finished round that is not a whole copy in the store: rows were refused, or the paging was `unsteady`. */
  complete: boolean
  unsteady?: boolean
}

export interface SyncOptions {
  call: ServiceApiCall
  store: MessageStore
  account: string
  /** The checkpoint file (`checkpointPath`): the round's position, never its data. */
  checkpoint: string
  budget: RunBudget
  rescan?: boolean
  now?: () => Date
}

/**
 * One run of a round over LinkedIn's whole snapshot. Each page goes into the store as it arrives and the checkpoint
 * moves after it, so a stop loses nothing and the next run reads on from there. Only when all `total` pages are in
 * does the round become records, in one import: the converter finds the owner from PROFILE and INVITATIONS beside
 * INBOX, keeps a domain that spans pages as one document and numbers identical rows across pages, none of which it can
 * do page by page. The staged pages are then removed. A round is complete only when every page was stored and the
 * import refused nothing, the mark a later sweep of what a snapshot no longer holds may trust.
 */
export const syncSnapshot = async ({
  call,
  store,
  account,
  checkpoint,
  budget,
  rescan = false,
  now = () => new Date(),
}: SyncOptions): Promise<SyncReport> => {
  const key = { provider: PROVIDER.name, account }
  const staged = async (start: number) => (await store.sync.syncState(key, STAGED(start)))?.value
  // Kept in the store beside the pages, so a lost checkpoint still says how many there are to remove.
  const stagedCount = async () =>
    parsed(v.pipe(v.number(), v.integer(), v.minValue(0)), (await store.sync.syncState(key, STAGED_COUNT))?.value) ?? 0
  const drop = async (cursor: Cursor | undefined) => {
    clearCheckpoint(checkpoint)
    const count = Math.max(cursor?.total ?? 0, await stagedCount())
    for (let start = 0; start < count; start++) await store.sync.clearSyncState(key, STAGED(start))
    await store.sync.clearSyncState(key, STAGED_COUNT)
  }

  let cursor = roundOf(checkpoint)?.cursor
  if (rescan) {
    await drop(cursor)
    cursor = undefined
  }
  // A store replaced or an account removed since the checkpoint leaves pages the round counts on missing.
  if (cursor)
    for (let start = 0; start < cursor.start; start++)
      if ((await staged(start)) === undefined) {
        await drop(cursor)
        cursor = undefined
        break
      }

  let requests = 0
  const stop = () => {
    const taken = budget.take()
    return taken === "deadline" && budget.first?.() ? null : taken
  }
  const partial = (stopped: BudgetStop): SyncReport => ({
    state: "partial",
    stopped,
    progress: { done: cursor?.start ?? 0, total: (cursor && lengthOf(cursor)) ?? null, requests },
    round: cursor?.round ?? null,
    complete: false,
  })
  const incomplete = async (message: string) => {
    await drop(cursor)
    return new CliError("provider_error", message, { reason: "snapshot.incomplete", retryable: true })
  }

  for (;;) {
    const start = cursor?.start ?? 0
    const stopped = stop()
    if (stopped) return partial(stopped)
    requests++
    let page: Awaited<ReturnType<typeof readPage>>
    try {
      page = await readPage(call, start)
    } catch (error) {
      // A page of this round already answered, so the token worked: a 401 now is the token's end.
      if (start > 0 && isCliError(error) && error.details.reason === "snapshot.not-enabled") throw tokenExpired()
      throw error
    }
    if (page === undefined) {
      if (cursor === undefined)
        throw new CliError("provider_error", EMPTY, { reason: "snapshot.empty", retryable: true })
      // LinkedIn's docs make its "No data found" the end and `total` a count that "may not fully reflect" the pages,
      // so an end before `total` is taken, but the round may not pass for the whole copy a sweep could trust.
      if (start < cursor.total) cursor = { ...cursor, unsteady: true }
      break
    }
    if (page.domains.length === 0) throw await incomplete(BLANK_PAGE)
    if (start === MAX_PAGES) throw await incomplete(ENDLESS)
    const unsteady = cursor?.unsteady || (cursor !== undefined && page.total !== cursor.total)
    if (start + 1 > (await stagedCount())) await store.sync.setSyncState(key, STAGED_COUNT, String(start + 1))
    await store.sync.setSyncState(key, STAGED(start), JSON.stringify(page.domains))
    cursor = {
      start: start + 1,
      total: cursor?.total ?? page.total,
      round: cursor?.round ?? now().toISOString(),
      ...(unsteady ? { unsteady: true as const } : {}),
    }
    saveCheckpoint(checkpoint, { cursor, done: cursor.start, total: lengthOf(cursor) }, now())
  }

  const pages: LinkedinSnapshotPage[] = []
  for (let start = 0; start < cursor.start; start++) {
    const domains = parsed(v.array(v.custom<LinkedinSnapshotPage>(isPage)), await staged(start))
    if (domains === undefined) throw await incomplete(INCOMPLETE)
    for (const domain of domains) pages.push(domain)
  }
  const domains: Record<string, number> = {}
  for (const { snapshotDomain, snapshotData } of pages)
    domains[snapshotDomain] = (domains[snapshotDomain] ?? 0) + snapshotData.length
  if (Object.values(domains).every((rows) => rows === 0)) {
    await drop(cursor)
    throw new CliError("provider_error", NO_ROWS, { reason: "snapshot.empty", retryable: true })
  }
  const receipt = await ingestLinkedin(store, linkedinSnapshotFiles(pages), {
    provider: PROVIDER.name,
    account,
    batchId: `${IDENTITY.command}-snapshot-${cursor.round}`,
  })
  const unsteady = cursor.unsteady === true
  const synced: Synced = {
    at: now().toISOString(),
    round: cursor.round,
    pages: cursor.start,
    domains,
    ...(unsteady ? { unsteady } : {}),
  }
  const complete = receipt.refused === 0 && !unsteady
  if (receipt.refused === 0) await store.sync.setSyncState(key, LAST_ROUND, JSON.stringify(synced))
  const total = cursor.start
  await drop(cursor)
  return {
    state: "complete",
    progress: { done: total, total, requests },
    round: null,
    synced,
    receipt,
    complete,
    ...(unsteady ? { unsteady } : {}),
  }
}

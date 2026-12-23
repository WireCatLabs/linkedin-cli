import { CliError, isCliError, resolvePaths } from "@wirecat/cli-base"
import {
  type AccountKey,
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
import { type ChangesReport, type ReconcileReport, reconcile, syncChanges } from "./changes.js"
import { IDENTITY } from "./identity.js"
import { tokenExpired } from "./linkedin/http.js"
import { memberOf } from "./linkedin/member.js"
import { isPage, readPage } from "./linkedin/snapshot.js"
import { PROVIDER } from "./provider.js"
import { missingRows, type RowKeys, roundRows, rowKeysOf } from "./round-rows.js"
import { stagedPages } from "./staged-pages.js"

/** The last round whose every page reached the store: what `status` reports as the last sync. */
const LAST_ROUND = "snapshot"
/** When the last round was read to its end and imported, saved or not: the daily wait counts from it. */
const ROUND_ENDED = "snapshot-ended"
// Where earlier builds staged pages, in wirecat.db; the count was written before each page, so it bounds them.
const LEGACY_COUNT = "snapshot-pages"
const LEGACY_PAGE = (start: number) => `snapshot-page:${start}`
// LinkedIn's end is its "No data found" answer, and `paging.total` may count fewer pages than there are (see readPage);
// the owner's snapshot had 46. A bound keeps a snapshot that never ends from reading forever.
const MAX_PAGES = 400

const EMPTY =
  "LinkedIn answered no snapshot page at all, which is not a member's whole copy; nothing was changed. Try again later"
const NO_ROWS = "LinkedIn's snapshot has pages but no rows, which is not a member's whole copy; nothing was changed"
const INCOMPLETE =
  "the pages this sync had stored for the round are gone, so the copy is not whole; nothing was changed and the next " +
  "run starts the round over"
/** Why a round imported in full still cannot count as LinkedIn's whole copy. */
export const UNSTEADY = "LinkedIn's page count changed during the round or did not match where the pages ended"
/** After this many restarts of one round, it needs one run long enough to end before LinkedIn changes it again. */
export const RESTARTS = 2
const ENDLESS =
  `LinkedIn's snapshot went on past ${MAX_PAGES} pages without its end, so the copy is not whole; nothing was ` +
  "changed and the next run starts the round over"
const BLANK_PAGE =
  "LinkedIn answered a snapshot page with no domain in it instead of its end, so the copy is not whole; nothing was " +
  "changed and the next run starts the round over"

/**
 * Where a round stands: the member it reads, the next page to read, the `total` its first page announced, when that
 * page was read, whether a later page announced another `total`, and how many rounds before it LinkedIn's changes
 * cut short since a round last finished. A run that fails right after a restart loses the count, which only delays
 * the advice.
 */
const CURSOR = v.strictObject({
  account: v.string(),
  start: v.pipe(v.number(), v.integer(), v.minValue(1)),
  total: v.pipe(v.number(), v.integer(), v.minValue(1)),
  started_at: v.string(),
  unsteady: v.optional(v.literal(true)),
  restarts: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
})
type Cursor = v.InferOutput<typeof CURSOR>

/** The round's length for progress, or none once the pages outrun what LinkedIn announced (WC-LIFE-14). */
export const lengthOf = ({ start, total }: Cursor) => (start <= total ? total : undefined)

const count = v.pipe(v.number(), v.integer(), v.minValue(0))
/** The last round that reached the store, as `status` and `sync` answer it. */
export const SYNCED = v.object({
  at: v.string(),
  round_started_at: v.optional(v.string()),
  pages: count,
  domains: v.record(v.string(), count),
  /** Imported, but its paging was unsteady, so no sweep may take it for LinkedIn's whole copy. */
  unsteady: v.optional(v.literal(true)),
  /** Read in one go to LinkedIn's end, steady, never restarted, nothing refused: what the next round compares with. */
  whole: v.optional(v.literal(true)),
})
type Synced = v.InferOutput<typeof SYNCED>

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

type SyncState = Pick<MessageStore, "sync">

const DOMAINS = v.array(v.custom<LinkedinSnapshotPage>(isPage))

/** A page as data: the order of a row's keys is how JSON spelled it, not what LinkedIn holds. */
const canonical = (domains: readonly LinkedinSnapshotPage[]) =>
  JSON.stringify(
    domains.map(({ snapshotDomain, snapshotData }) => [
      snapshotDomain,
      snapshotData.map((row) => Object.entries(row).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    ]),
  )

const keyOf = (account: string): AccountKey => ({ provider: PROVIDER.name, account })

export const lastRoundOf = async (store: SyncState, account: string): Promise<Synced | undefined> =>
  parsed(SYNCED, (await store.sync.syncState(keyOf(account), LAST_ROUND))?.value)

export const checkpointFor = (env: NodeJS.ProcessEnv, profile: string) =>
  checkpointPath(resolvePaths({ appName: IDENTITY.appName, prefix: IDENTITY.envPrefix, env }).state, profile, "sync")

/** The profile's round in progress for this member; one of another member, or damaged, is none. */
export const roundOf = (checkpoint: string, account: string) => {
  const point = readCheckpoint(checkpoint)
  const cursor = v.safeParse(CURSOR, point?.cursor)
  return point && cursor.success && cursor.output.account === account
    ? { cursor: cursor.output, updatedAt: point.updated_at }
    : undefined
}

/** Pages an earlier version staged in wirecat.db: deleted at this member's next sync. */
const dropLegacyPages = async (store: SyncState, account: string) => {
  const key = keyOf(account)
  const legacy = await store.sync.syncState(key, LEGACY_COUNT)
  if (legacy === undefined) return
  const staged = parsed(count, legacy.value) ?? MAX_PAGES
  for (let start = 0; start < staged; start++) await store.sync.clearSyncState(key, LEGACY_PAGE(start))
  await store.sync.clearSyncState(key, LEGACY_COUNT)
}

export interface SyncReport {
  state: "partial" | "complete"
  stopped: BudgetStop | null
  /** Pages of the current round staged, of `total`; `requests` this run sent for pages. */
  progress: { done: number; total: number | null; requests: number }
  /** When the round's first page was read; `null` once the round is done. */
  roundStartedAt: string | null
  /** The finished round, written into the store as records. */
  synced: Synced | null
  receipt: (IngestReceipt & { export: ImportIssue[] }) | null
  /** The last finished round is a whole copy in the store: no row refused, the paging steady. */
  complete: boolean
  /** The store refused rows of the last finished round, in this run or an earlier one. */
  roundRefused: boolean
  unsteady: boolean
  /** LinkedIn rebuilt its snapshot since the last run: the staged round was dropped and read again from page 0. */
  restarted: boolean
  /** Rounds LinkedIn's changes cut short since a round last finished. */
  restarts: number
  /**
   * A partial run: `continue` when the same command again goes on, `stuck` when the run had no time for a page;
   * `null` once complete or when a cancelled run read no page.
   */
  next: "continue" | "stuck" | null
  /** `skipped`: a whole round ended less than a day ago and none is in progress, so no page was read. */
  snapshot: "read" | "skipped"
  /** When the next round may start without --rescan. */
  nextSnapshotAt: string | null
  /** Whether the round let the store drop what LinkedIn no longer lists, and if not, why. */
  deletions: Deletions | null
  changes: ChangesReport | null
  /** Why the changelog part failed; the snapshot part ran regardless. */
  changesFailure: { code: CliError["code"]; reason: string; message: string } | null
  reconciled: ReconcileReport | null
  /** The round found no owner, so every message reads as incoming and no fresh message was replaced. */
  noOwner: boolean
}

/**
 * `first-round`: no earlier whole round to compare with. `not-whole`: this round was unsteady or restarted.
 * `previous-not-whole`: the round before was. `rows-missing`: a row of the round before is not in this one, which a
 * file LinkedIn cut short would also show; the next whole round that still lacks it lets the deletion through.
 */
export const HELD = ["first-round", "not-whole", "previous-not-whole", "rows-missing"] as const
export interface Deletions {
  checked: boolean
  held: (typeof HELD)[number] | null
  /** The domains that lost a row of the round before, and how many. */
  missing: Record<string, number>
}

/** A new round starts at most once a day: LinkedIn's snapshot lags by hours to days, and a round is dozens of pages. */
export const SNAPSHOT_EVERY = 24 * 3_600_000

/**
 * Deletions pass only when two whole rounds in a row agree that a row is gone: every row of the previous whole round
 * is in this one, so whatever the sweep removes was missing from both. A file LinkedIn cut short below cli-core's
 * per-file hold (half of ten or more), even one that grew at the same time, would otherwise delete real records.
 */
export const deletionsFor = (
  whole: boolean,
  previous: Synced | undefined,
  previousRows: RowKeys | undefined,
  rows: RowKeys,
): Deletions => {
  const held = (why: Deletions["held"], missing: Record<string, number> = {}): Deletions => ({
    checked: false,
    held: why,
    missing,
  })
  if (!whole) return held("not-whole")
  if (previous === undefined) return held("first-round")
  if (!previous.whole || previousRows === undefined) return held("previous-not-whole")
  const missing = missingRows(previousRows, rows)
  return Object.keys(missing).length > 0 ? held("rows-missing", missing) : { checked: true, held: null, missing: {} }
}

/** Whether the copy holds all LinkedIn has to give: the one place that weighs every part of a run. */
export const isWhole = ({ complete, changes, changesFailure }: SyncReport): boolean =>
  complete && changesFailure === null && !changes?.more && !changes?.gap

export interface SyncOptions {
  call: ServiceApiCall
  store: Pick<MessageStore, "sync" | "records">
  profile: string
  /** The member `session start` recorded for the profile. */
  account: string
  /** The checkpoint file (`checkpointPath`); the round's pages are staged beside it. */
  checkpoint: string
  budget: RunBudget
  /** The changelog's own: `--max-pages` bounds the snapshot alone. */
  changesBudget: RunBudget
  rescan?: boolean
  /** How many records a held file may still drop (`sync --allow-deletions`). */
  allowDeletions?: number
  now?: () => Date
}

const stopOf = (budget: RunBudget) => {
  const taken = budget.take()
  return taken === "deadline" && budget.first?.() ? null : taken
}

const OWNERLESS = "the owner's profile page was not found"

const failureOf = (error: unknown) =>
  isCliError(error)
    ? {
        code: error.code,
        reason: typeof error.details.reason === "string" ? error.details.reason : "changes.failed",
        message: error.message,
      }
    : undefined

/**
 * One run of a round over LinkedIn's whole snapshot, for the member the profile signed in as. Each page is staged as
 * it arrives and the checkpoint moves after it, so a stop loses nothing and the next run reads on from there. Only
 * at LinkedIn's "No data found" does the round become records, in one import: the converter finds the owner from
 * PROFILE and INVITATIONS beside INBOX, keeps a domain that spans pages as one document and numbers identical rows
 * across pages, none of which it can do page by page. The staged pages are then removed. A round is complete only
 * when every page was stored and the import refused nothing. Before the round, the changelog's fresh messages (at
 * most once an hour); a new round itself starts at most once a day. After it, the fresh messages the snapshot now
 * holds are replaced by its copy (`reconcile`), and what LinkedIn no longer lists goes only as `deletionsFor` allows.
 */
export const syncProfile = async ({
  call,
  store,
  profile,
  account,
  checkpoint,
  budget,
  changesBudget,
  rescan = false,
  allowDeletions,
  now = () => new Date(),
}: SyncOptions): Promise<SyncReport> => {
  const member = await memberOf(call)
  if (member.id !== account)
    throw new CliError(
      "authentication_error",
      `this token is another LinkedIn member's than the one profile ${profile} signed in as; sign in with this ` +
        "profile's own token",
      { reason: "sync.other-member", check: "session.start" },
    )
  await dropLegacyPages(store, account)

  // The changelog first: a failure there (throttled, not enabled yet) is reported, and the snapshot still runs.
  let changes: ChangesReport | null = null
  let changesFailure: SyncReport["changesFailure"] = null
  try {
    changes = await syncChanges({ call, store, account, now: now(), stop: () => stopOf(changesBudget) !== null })
  } catch (error) {
    const failure = failureOf(error)
    if (failure === undefined || failure.code === "timeout" || failure.code === "cancelled") throw error
    changesFailure = failure
  }

  const pages = stagedPages(checkpoint)
  const drop = () => {
    clearCheckpoint(checkpoint)
    pages.drop()
  }
  let cursor = rescan ? undefined : roundOf(checkpoint, account)?.cursor
  // No round of this member, or one whose pages are gone: whatever is staged is not this round's.
  if (cursor === undefined || [...Array(cursor.start).keys()].some((start) => !pages.has(start))) {
    drop()
    cursor = undefined
  }
  const previous = await lastRoundOf(store, account)
  // The fresh messages a round imported in an earlier run may already hold: a local pass, so every run makes it.
  const replaceFresh = (round: { noOwner?: boolean; wholeRoundStartedAt?: string } = {}) =>
    reconcile({ store, account, batch: now().toISOString(), now: now(), ...round })
  const extra = { changes, changesFailure, noOwner: false, deletions: null }
  // Apart from the last saved round: a round the store refused rows of is not saved, yet it was read.
  const ended = (await store.sync.syncState(keyOf(account), ROUND_ENDED))?.value ?? previous?.at
  // A round's end is noted always, the round itself only when the store took every row.
  const lastRefused = ended !== undefined && ended !== previous?.at
  const due = ended === undefined ? undefined : Date.parse(ended) + SNAPSHOT_EVERY
  // A round in progress always goes on: only a new one waits for its day.
  if (cursor === undefined && !rescan && due !== undefined && now().getTime() < due)
    return {
      state: "complete",
      stopped: null,
      progress: { done: previous?.pages ?? 0, total: previous?.pages ?? null, requests: 0 },
      roundStartedAt: null,
      synced: null,
      receipt: null,
      complete: previous !== undefined && !previous.unsteady && !lastRefused,
      roundRefused: lastRefused,
      unsteady: previous?.unsteady === true,
      restarted: false,
      restarts: 0,
      next: changes?.more ? "continue" : null,
      snapshot: "skipped",
      nextSnapshotAt: new Date(due).toISOString(),
      reconciled: await replaceFresh(),
      ...extra,
    }

  let requests = 0
  let read = 0
  let answered = cursor !== undefined
  let restarted = false
  let restarts = cursor?.restarts ?? 0
  const stop = () => stopOf(budget)
  const pageAt = async (start: number) => {
    requests++
    try {
      const page = await readPage(call, start)
      answered = true
      return page
    } catch (error) {
      // A page of this round already answered, so the token worked: a 401 now is the token's end.
      if (answered && isCliError(error) && error.details.reason === "snapshot.not-enabled") throw tokenExpired()
      throw error
    }
  }
  const incomplete = (message: string) => {
    drop()
    return new CliError("provider_error", message, { reason: "snapshot.incomplete", retryable: true })
  }
  const partial = async (stopped: BudgetStop): Promise<SyncReport> => ({
    reconciled: await replaceFresh(),
    state: "partial",
    stopped,
    progress: { done: cursor?.start ?? 0, total: (cursor && lengthOf(cursor)) ?? null, requests },
    roundStartedAt: cursor?.started_at ?? null,
    synced: null,
    receipt: null,
    complete: false,
    roundRefused: false,
    unsteady: false,
    restarted,
    restarts,
    next: read > 0 || (changes?.events ?? 0) > 0 ? "continue" : stopped === "cancelled" ? null : "stuck",
    snapshot: "read",
    nextSnapshotAt: null,
    ...extra,
  })

  // A resumed round re-reads its last staged page first. New rows move LinkedIn's pages along, and a round read across
  // that change would keep one row twice and miss another, so any difference starts the round over. The check rides
  // on the first page's budget, so a run of one page still moves on.
  let check = cursor !== undefined
  for (;;) {
    const stopped = stop()
    if (stopped) return partial(stopped)
    if (check && cursor) {
      check = false
      const last = cursor.start - 1
      const again = await pageAt(last)
      const staged = parsed(DOMAINS, pages.read(last))
      if (again === undefined || staged === undefined || canonical(again.domains) !== canonical(staged)) {
        drop()
        cursor = undefined
        restarted = true
        restarts++
      }
    }
    const start = cursor?.start ?? 0
    const page = await pageAt(start)
    if (page === undefined) {
      if (cursor === undefined)
        throw new CliError("provider_error", EMPTY, { reason: "snapshot.empty", retryable: true })
      // LinkedIn's docs make its "No data found" the end and `total` a count that "may not fully reflect" the pages,
      // so an end before `total` is taken, but the round may not pass for the whole copy a sweep could trust.
      if (start < cursor.total) cursor = { ...cursor, unsteady: true }
      break
    }
    if (page.domains.length === 0) throw incomplete(BLANK_PAGE)
    if (start === MAX_PAGES) throw incomplete(ENDLESS)
    const unsteady = cursor?.unsteady || (cursor !== undefined && page.total !== cursor.total)
    pages.write(start, JSON.stringify(page.domains))
    read++
    cursor = {
      account,
      start: start + 1,
      total: cursor?.total ?? page.total,
      started_at: cursor?.started_at ?? now().toISOString(),
      ...(unsteady ? { unsteady: true as const } : {}),
      ...(restarts > 0 ? { restarts } : {}),
    }
    saveCheckpoint(checkpoint, { cursor, done: cursor.start, total: lengthOf(cursor) }, now())
  }

  const domains: LinkedinSnapshotPage[] = []
  for (let start = 0; start < cursor.start; start++) {
    const staged = parsed(DOMAINS, pages.read(start))
    if (staged === undefined) throw incomplete(INCOMPLETE)
    for (const domain of staged) domains.push(domain)
  }
  const rows: Record<string, number> = {}
  for (const { snapshotDomain, snapshotData } of domains)
    rows[snapshotDomain] = (rows[snapshotDomain] ?? 0) + snapshotData.length
  if (Object.values(rows).every((none) => none === 0)) {
    drop()
    throw new CliError("provider_error", NO_ROWS, { reason: "snapshot.empty", retryable: true })
  }
  const unsteady = cursor.unsteady === true
  // A restart, in this run or an earlier one, means LinkedIn changed the snapshot while it was read.
  const steady = !unsteady && restarts === 0
  const rowKeys = rowKeysOf(domains)
  const saved = roundRows(checkpoint)
  const deletions = deletionsFor(steady, previous, saved.read(account, previous?.round_started_at), rowKeys)
  const receipt = await ingestLinkedin(store, linkedinSnapshotFiles(domains), {
    provider: PROVIDER.name,
    account,
    batchId: `${IDENTITY.command}-snapshot-${cursor.started_at}`,
    ...(deletions.checked
      ? {
          complete: {
            since: Date.parse(cursor.started_at),
            ...(allowDeletions === undefined ? {} : { allowDeletions }),
          },
        }
      : {}),
  })
  const synced: Synced = {
    at: now().toISOString(),
    round_started_at: cursor.started_at,
    pages: cursor.start,
    domains: rows,
    ...(unsteady ? { unsteady } : {}),
    ...(steady && receipt.refused === 0 ? { whole: true as const } : {}),
  }
  if (receipt.refused === 0) await store.sync.setSyncState(keyOf(account), LAST_ROUND, JSON.stringify(synced))
  if (synced.whole) saved.write(account, cursor.started_at, rowKeys)
  else saved.drop()
  await store.sync.setSyncState(keyOf(account), ROUND_ENDED, synced.at)
  const total = cursor.start
  drop()
  // cli-core says so only in words: the converter's issue when neither PROFILE nor INVITATIONS names the owner.
  const noOwner = receipt.export.some(({ message }) => message.includes(OWNERLESS))
  const reconciled = await replaceFresh({
    noOwner,
    ...(synced.whole && synced.round_started_at ? { wholeRoundStartedAt: synced.round_started_at } : {}),
  })
  return {
    ...extra,
    deletions,
    reconciled,
    noOwner,
    snapshot: "read",
    nextSnapshotAt: new Date(Date.parse(synced.at) + SNAPSHOT_EVERY).toISOString(),
    state: "complete",
    stopped: null,
    progress: { done: total, total, requests },
    roundStartedAt: null,
    synced,
    receipt,
    complete: receipt.refused === 0 && !unsteady,
    roundRefused: receipt.refused > 0,
    unsteady,
    restarted,
    restarts,
    next: changes?.more ? "continue" : null,
  }
}

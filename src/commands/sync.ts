import { dirname, join } from "node:path"
import { CliError, isCliError } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import type { NextStep } from "@wirecat/cli-base/standards"
import {
  acquireLock,
  answerEntity,
  FETCH,
  itemOf,
  type MessageStore,
  openAppStore,
  outputFor,
  positiveCount,
  recalledAccount,
  renderAnswer,
  runBudgetOf,
} from "@wirecat/cli-core"
import { Command } from "commander"
import * as v from "valibot"
import { contextOf, tokenOf } from "../context.js"
import { IDENTITY } from "../identity.js"
import { linkedinCall, REQUESTS } from "../linkedin/call.js"
import { syncFailure } from "../linkedin/http.js"
import { PROVIDER } from "../provider.js"
import { checkpointFor, HELD, isWhole, RESTARTS, SYNCED, type SyncReport, syncProfile, UNSTEADY } from "../sync.js"
import { tracked } from "./tracked.js"
import { worded } from "./words.js"

const count = v.pipe(v.number(), v.integer(), v.minValue(0))
const text = v.string()
const rows = v.array(v.looseObject({}))
const when = v.nullable(text)

const CHANGES = v.strictObject({
  state: v.picklist(["read", "skipped"]),
  next_read_at: text,
  since: when,
  events: count,
  written: v.strictObject({ created: count, updated: count, deleted: count }),
  known: count,
  skipped: v.strictObject({ other: count, failed: count, unreadable: count, finished: count, edits: count }),
  more: v.boolean(),
  stuck: v.boolean(),
  refused: count,
  gap: v.boolean(),
})

const SWEEP = v.strictObject({
  deleted: count,
  units: v.array(
    v.strictObject({
      unit: text,
      stored: count,
      listed: count,
      unlisted: count,
      deleted: count,
      held: v.optional(text),
    }),
  ),
})

const LINKEDIN_SYNC = v.strictObject({
  provider: text,
  profile: text,
  account: text,
  state: v.picklist(["partial", "complete"]),
  complete: v.boolean(),
  stopped: v.nullable(v.picklist(["requests", "deadline", "cancelled"])),
  progress: v.strictObject({ done: count, total: v.nullable(count), requests: count }),
  round_started_at: v.nullable(text),
  restarted: v.boolean(),
  synced: v.nullable(v.strictObject(SYNCED.entries)),
  receipt: v.nullable(
    v.strictObject({
      dry_run: v.boolean(),
      source: v.nullable(v.strictObject({ provider: text, account: text, batch_id: text })),
      created: count,
      updated: count,
      unchanged: count,
      deleted: count,
      refused: count,
      proposed: v.array(text),
      waiting: rows,
      flagged: rows,
      unmatched: rows,
      ignored: rows,
      relationships: v.looseObject({}),
      notices: rows,
      errors: rows,
      export: rows,
      truncated: v.boolean(),
      sweep: v.nullable(SWEEP),
    }),
  ),
  snapshot: v.picklist(["read", "skipped"]),
  next_snapshot_at: when,
  deletions: v.nullable(
    v.strictObject({ checked: v.boolean(), held: v.nullable(v.picklist(HELD)), missing: v.record(text, count) }),
  ),
  changes: v.nullable(CHANGES),
  replaced: v.nullable(v.strictObject({ replaced: count, named: count, waiting: count, refused: count })),
})

export const withStore = async <T>(
  { env, track }: { env: NodeJS.ProcessEnv; track: Parameters<typeof tracked>[1] },
  readOnly: boolean,
  work: (store: MessageStore) => Promise<T>,
) => {
  const store = await openAppStore(env, { app: IDENTITY, provider: PROVIDER, readOnly })
  const close = tracked(store, track)
  try {
    return await work(store)
  } finally {
    await close()
  }
}

/**
 * The member `session start` checked for this profile: a sync never adopts whatever member a token names. github-cli
 * has the same lookup (`src/account.ts`); cli-core#3639 asks for one in cli-core.
 */
const accountOf = (profile: string, env: NodeJS.ProcessEnv): string => {
  const recalled = recalledAccount(IDENTITY, PROVIDER.name, profile, env)?.account
  if (recalled === undefined)
    throw new CliError(
      "authentication_error",
      `profile ${profile} has no LinkedIn member on record: run \`${IDENTITY.command} ${profile} session start\``,
      { reason: "session.missing" },
    )
  return recalled
}

/** One sync of a profile at a time: a second one would drop the pages the first is staging. */
const syncLock = (checkpoint: string) =>
  acquireLock(join(dirname(checkpoint), "sync.lock")).catch((error: unknown) => {
    if (!isCliError(error) || error.details.reason !== "file.locked") throw error
    throw new CliError("provider_unavailable", "another sync of this profile is running; retry when it ends", {
      reason: "sync.running",
      retryable: true,
      holders: error.details.holders,
    })
  })

export const syncStep = (args: Record<string, unknown>, why: string): NextStep => ({
  kind: "command",
  step: "linkedin.sync",
  command: "sync",
  args,
  why,
  safe_to_auto_execute: true,
})

const receiptOf = (receipt: NonNullable<SyncReport["receipt"]>) => ({
  dry_run: receipt.dryRun,
  source: receipt.source && {
    provider: receipt.source.provider,
    account: receipt.source.account,
    batch_id: receipt.source.batchId,
  },
  created: receipt.created,
  updated: receipt.updated,
  unchanged: receipt.unchanged,
  deleted: receipt.deleted,
  refused: receipt.refused,
  proposed: receipt.proposed,
  waiting: receipt.waiting,
  flagged: receipt.flagged,
  unmatched: receipt.unmatched,
  ignored: receipt.ignored,
  relationships: receipt.relationships,
  notices: receipt.notices,
  errors: receipt.errors,
  export: receipt.export,
  truncated: receipt.truncated,
  sweep: receipt.sweep ?? null,
})

const issuesOf = (report: SyncReport) => [
  ...(report.receipt?.errors ?? []).map((one) => ({
    code: "validation_error" as const,
    reason: one.code,
    source: one.pointer || "/",
  })),
  ...(report.roundRefused && report.receipt === null
    ? [{ code: "validation_error" as const, reason: "snapshot.refused", source: "/snapshot", message: REFUSED }]
    : []),
  ...(report.unsteady
    ? [{ code: "provider_error" as const, reason: "snapshot.unsteady", source: "/paging/total", message: UNSTEADY }]
    : []),
  ...(report.next === "stuck"
    ? [{ code: "timeout" as const, reason: "sync.no-progress", source: "/progress", message: NO_PROGRESS }]
    : []),
  ...(report.state === "partial" && report.restarted && report.restarts >= RESTARTS
    ? [{ code: "provider_error" as const, reason: "snapshot.restarting", source: "/restarted", message: RESTARTING }]
    : []),
  ...(report.changesFailure
    ? [
        {
          code: report.changesFailure.code,
          reason: report.changesFailure.reason,
          source: "/changes",
          message: report.changesFailure.message,
        },
      ]
    : []),
  ...(report.noOwner
    ? [{ code: "provider_error" as const, reason: "snapshot.no-owner", source: "/replaced", message: NO_OWNER }]
    : []),
  ...(report.changes?.stuck
    ? [{ code: "provider_error" as const, reason: "changes.stuck", source: "/changes/stuck", message: STUCK }]
    : []),
  ...(report.changes?.gap && !report.changes.stuck
    ? [{ code: "provider_error" as const, reason: "changes.gap", source: "/changes/gap", message: GAP }]
    : []),
  ...(report.changes?.more && !report.changes.stuck
    ? [{ code: "timeout" as const, reason: "changes.more", source: "/changes/more", message: MORE }]
    : []),
]

const NO_PROGRESS = "the run ended before it could read a page. Give sync more time with --timeout"

const RESTARTING =
  "LinkedIn rebuilt its snapshot between runs again, so the round started over. Run one sync with a long --timeout " +
  "and no --max-pages, so a round can end before the snapshot changes"

const STUCK =
  "more than 50 changelog events share one instant, so the changelog cannot page through them; the next read starts " +
  "after that instant, and the messages it skipped come with the next snapshot round"

const GAP =
  "a change from LinkedIn's changelog was refused or could not be reached, so the copy may lack it; a whole snapshot " +
  "round two days or more later brings it, as LinkedIn's snapshot lags"

const MORE = "the changelog has more changes than this run read; run sync again to read on"

const REFUSED =
  "the store refused rows of the last snapshot round, so the copy lacks them; sync --rescan reads the snapshot again " +
  "and names them"

const NO_OWNER =
  "LinkedIn's snapshot named no owner (no PROFILE name that sent a message, no sent invitation), so every message " +
  "reads as incoming and no fresh message was replaced by its snapshot copy"

export const syncCommand = (): Command =>
  answerEntity(
    annotate(new Command("sync"), {
      effects: FETCH,
      offline: false,
      cooperative: true,
      partial: true,
      examples: [
        `${IDENTITY.command} personal sync`,
        `${IDENTITY.command} personal sync --max-pages 10 --json`,
        `${IDENTITY.command} personal sync --rescan`,
      ],
    }),
    "linkedin_sync",
    LINKEDIN_SYNC,
  )
    .summary("copy fresh messages and LinkedIn's whole snapshot of your data to this computer")
    .description(
      "copy fresh messages from LinkedIn's changelog (at most once an hour) and LinkedIn's whole snapshot of your " +
        "data (a new round at most once a day) into the local store, where chats, messages and wcat search find " +
        "them; a run stops before its deadline or --max-pages and the next one goes on from there",
    )
    .option(
      "--rescan",
      "start the snapshot over from its first page now, dropping a round in progress and not waiting for its day",
    )
    .option("--max-pages <pages>", "at most this many new snapshot pages in this run", positiveCount("--max-pages"))
    .option(
      "--allow-deletions <count>",
      "let a file the store holds back drop up to this many records LinkedIn no longer lists",
      positiveCount("--allow-deletions"),
    )
    .action(async function (this: Command, opts: { rescan?: boolean; maxPages?: number; allowDeletions?: number }) {
      const context = contextOf(this)
      const { env, profile, run, environment, track } = context
      const answer = await run(async () => {
        const token = tokenOf(this)
        const account = accountOf(profile, env)
        const checkpoint = checkpointFor(env, profile)
        const lock = await syncLock(checkpoint)
        const release = tracked({ close: () => lock.release() }, track)
        const report = await withStore(context, false, (store) =>
          syncProfile({
            call: linkedinCall({ fetch: REQUESTS.fetch(this), token: () => token, failure: syncFailure }),
            store,
            profile,
            account,
            checkpoint,
            budget: runBudgetOf(this, opts.maxPages),
            changesBudget: runBudgetOf(this),
            ...(opts.rescan ? { rescan: true } : {}),
            ...(opts.allowDeletions === undefined ? {} : { allowDeletions: opts.allowDeletions }),
            ...(environment.now ? { now: environment.now } : {}),
          }).catch((error: unknown) => {
            throw worded(error, profile)
          }),
        ).finally(release)
        // The same command again, never --rescan: that would drop the round this run leaves in progress.
        const again = Object.fromEntries(
          Object.entries({
            max_pages: opts.maxPages,
            timeout: this.optsWithGlobals<{ timeout?: string }>().timeout,
          }).filter(([, value]) => value !== undefined),
        )
        const issues = issuesOf(report)
        return itemOf(
          {
            provider: PROVIDER.name,
            profile,
            account,
            state: report.state,
            complete: isWhole(report),
            stopped: report.stopped,
            progress: report.progress,
            round_started_at: report.roundStartedAt,
            restarted: report.restarted,
            synced: report.synced,
            receipt: report.receipt && receiptOf(report.receipt),
            snapshot: report.snapshot,
            next_snapshot_at: report.nextSnapshotAt,
            deletions: report.deletions,
            changes: report.changes,
            replaced: report.reconciled,
          },
          {
            ...(isWhole(report) ? {} : { meta: { complete: false, ...(issues.length ? { issues } : {}) } }),
            ...(report.next === "continue"
              ? {
                  next: [syncStep(again, "the sync stopped before its end, and running it again goes on from there")],
                }
              : {}),
          },
        )
      })
      renderAnswer(this, outputFor(this), answer)
    })

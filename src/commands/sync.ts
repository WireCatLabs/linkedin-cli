import { CliError } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import type { NextStep } from "@wirecat/cli-base/standards"
import {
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
import {
  checkpointFor,
  NO_PROGRESS,
  RESTARTING,
  RESTARTS,
  SYNCED,
  type SyncReport,
  syncProfile,
  UNSTEADY,
} from "../sync.js"

const count = v.pipe(v.number(), v.integer(), v.minValue(0))
const text = v.string()
const rows = v.array(v.looseObject({}))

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
    }),
  ),
})

export const withStore = async <T>(
  env: NodeJS.ProcessEnv,
  readOnly: boolean,
  work: (store: MessageStore) => Promise<T>,
) => {
  const store = await openAppStore(env, { app: IDENTITY, provider: PROVIDER, readOnly })
  try {
    return await work(store)
  } finally {
    await store.close()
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
})

const issuesOf = (report: SyncReport) => [
  ...(report.receipt?.errors ?? []).map((one) => ({
    code: "validation_error" as const,
    reason: one.code,
    source: one.pointer || "/",
  })),
  ...(report.unsteady
    ? [{ code: "provider_error" as const, reason: "snapshot.unsteady", source: "/paging/total", message: UNSTEADY }]
    : []),
  ...(report.next === "stuck"
    ? [{ code: "timeout" as const, reason: "sync.no-progress", source: "/progress", message: NO_PROGRESS }]
    : []),
  ...(report.state === "partial" && report.restarted && report.restarts >= RESTARTS
    ? [{ code: "provider_error" as const, reason: "snapshot.restarting", source: "/restarted", message: RESTARTING }]
    : []),
]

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
    .summary("copy LinkedIn's whole snapshot of your data into the local store")
    .description(
      "copy LinkedIn's whole snapshot of your data into the local store, where wcat search finds it; a run stops " +
        "before its deadline or --max-pages and the next one goes on from there",
    )
    .option("--rescan", "start the snapshot over from its first page, dropping a round in progress")
    .option("--max-pages <pages>", "at most this many new snapshot pages in this run", positiveCount("--max-pages"))
    .action(async function (this: Command, opts: { rescan?: boolean; maxPages?: number }) {
      const { env, profile, run } = contextOf(this)
      const answer = await run(async () => {
        const token = tokenOf(this)
        const account = accountOf(profile, env)
        const report = await withStore(env, false, (store) =>
          syncProfile({
            call: linkedinCall({ fetch: REQUESTS.fetch(this), token: () => token, failure: syncFailure }),
            store,
            profile,
            account,
            checkpoint: checkpointFor(env, profile),
            budget: runBudgetOf(this, opts.maxPages),
            ...(opts.rescan ? { rescan: true } : {}),
          }),
        )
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
            complete: report.complete,
            stopped: report.stopped,
            progress: report.progress,
            round_started_at: report.roundStartedAt,
            restarted: report.restarted,
            synced: report.synced,
            receipt: report.receipt && receiptOf(report.receipt),
          },
          {
            ...(report.complete ? {} : { meta: { complete: false, ...(issues.length ? { issues } : {}) } }),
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

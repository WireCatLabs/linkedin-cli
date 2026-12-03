import { existsSync } from "node:fs"
import { CliError } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import type { NextStep } from "@wirecat/cli-base/standards"
import {
  answerEntity,
  FETCH,
  itemOf,
  LOCAL_READ,
  type MessageStore,
  openAppStore,
  outputFor,
  positiveCount,
  progressLine,
  progressOf,
  recalledAccount,
  renderAnswer,
  runBudgetOf,
  storePath,
} from "@wirecat/cli-core"
import { Command } from "commander"
import * as v from "valibot"
import { contextOf, tokenOf } from "../context.js"
import { IDENTITY } from "../identity.js"
import { linkedinCall, REQUESTS } from "../linkedin/call.js"
import { syncFailure } from "../linkedin/http.js"
import { memberOf } from "../linkedin/member.js"
import { PROVIDER } from "../provider.js"
import { checkpointFor, lastRoundOf, lengthOf, roundOf, syncSnapshot, UNSTEADY } from "../sync.js"

const COVERAGE =
  "LinkedIn's whole copy of your data as of the last sync: messages, connections, invitations and profile; " +
  "LinkedIn's copy can lag days behind"

const count = v.pipe(v.number(), v.integer(), v.minValue(0))
const text = v.string()
const rows = v.array(v.looseObject({}))
const SYNCED = v.strictObject({
  at: text,
  round: v.optional(text),
  pages: count,
  domains: v.record(text, count),
  unsteady: v.optional(v.literal(true)),
})
const PROGRESS = {
  job: text,
  profile: text,
  done: count,
  total: v.nullable(count),
  remaining: v.nullable(count),
  state: v.picklist(["partial", "complete"]),
  updated_at: v.nullable(text),
  cursor_age_ms: v.nullable(count),
}

const LINKEDIN_SYNC = v.strictObject({
  profile: text,
  account: text,
  state: v.picklist(["partial", "complete"]),
  stopped: v.optional(v.picklist(["requests", "deadline", "cancelled"])),
  progress: v.strictObject({ done: count, total: v.nullable(count), requests: count }),
  round: v.nullable(text),
  synced: v.optional(SYNCED),
  receipt: v.optional(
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
  hint: v.optional(text),
})

const LINKEDIN_SYNC_PROGRESS = v.strictObject({
  ...PROGRESS,
  account: v.nullable(text),
  line: text,
  last_sync: v.nullable(SYNCED),
  coverage: text,
})

const withStore = async <T>(env: NodeJS.ProcessEnv, readOnly: boolean, work: (store: MessageStore) => Promise<T>) => {
  const store = await openAppStore(env, { app: IDENTITY, provider: PROVIDER, readOnly })
  try {
    return await work(store)
  } finally {
    await store.close()
  }
}

/**
 * The member `session start` checked for this profile: a sync never adopts whatever member a token names. github-cli
 * has the same lookup (`src/account.ts`); it belongs in cli-core.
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

const syncStep = (args: Record<string, unknown>, why: string): NextStep => ({
  kind: "command",
  step: "linkedin.sync",
  command: "sync",
  args,
  why,
  safe_to_auto_execute: true,
})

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
    .option("--max-pages <pages>", "at most this many snapshot pages in this run", positiveCount("--max-pages"))
    .action(async function (this: Command, opts: { rescan?: boolean; maxPages?: number }) {
      const { env, profile, run } = contextOf(this)
      const answer = await run(async () => {
        const token = tokenOf(this)
        const account = accountOf(profile, env)
        const call = linkedinCall({ fetch: REQUESTS.fetch(this), token: () => token, failure: syncFailure })
        const member = memberOf(
          await call("memberAuthorizations", {
            path: {},
            query: { q: "memberAndApplication" },
            headers: {},
            fields: {},
          }),
        )
        if (member.id !== account)
          throw new CliError(
            "authentication_error",
            `this token is another LinkedIn member's than the one profile ${profile} signed in as; run ` +
              `\`${IDENTITY.command} ${profile} session start\` again with this profile's own token`,
            { reason: "sync.other-member" },
          )
        const report = await withStore(env, false, (store) =>
          syncSnapshot({
            call,
            store,
            account,
            checkpoint: checkpointFor(env, profile),
            budget: runBudgetOf(this, opts.maxPages),
            ...(opts.rescan ? { rescan: true } : {}),
          }),
        )
        const timeout = this.optsWithGlobals<{ timeout?: string }>().timeout
        const again = Object.fromEntries(
          Object.entries({ max_pages: opts.maxPages, timeout }).filter(([, value]) => value !== undefined),
        )
        // The same command again, never --rescan: that would drop the round this run leaves in progress. A run that
        // moved nothing on would only repeat itself, so it gets no step.
        const stuck = report.state === "partial" && report.progress.requests === 0
        const progressAt = `${IDENTITY.command} ${profile} status`
        const hint =
          report.state === "complete"
            ? undefined
            : stuck
              ? `this run read no page: raise --timeout or --max-pages, then run sync again; see progress: ${progressAt}`
              : `run sync again to continue; see progress: ${progressAt}`
        const issues = [
          ...(report.receipt?.errors ?? []).map((one) => ({
            code: "validation_error" as const,
            reason: one.code,
            source: one.pointer || "/",
          })),
          ...(report.unsteady
            ? [
                {
                  code: "provider_error" as const,
                  reason: "snapshot.unsteady",
                  source: "/paging/total",
                  message: UNSTEADY,
                },
              ]
            : []),
        ]
        const { receipt, ...rest } = report
        const item = {
          profile,
          account,
          state: rest.state,
          ...(rest.stopped ? { stopped: rest.stopped } : {}),
          progress: rest.progress,
          round: rest.round,
          ...(rest.synced ? { synced: rest.synced } : {}),
          ...(receipt ? { receipt: receiptOf(receipt) } : {}),
          ...(hint ? { hint } : {}),
        }
        return itemOf(item, {
          ...(report.complete ? {} : { meta: { complete: false, ...(issues.length ? { issues } : {}) } }),
          ...(report.state === "partial" && !stuck
            ? { next: [syncStep(again, "the sync stopped before its end to answer in time; running it again goes on")] }
            : {}),
        })
      })
      renderAnswer(this, outputFor(this), answer)
    })

const receiptOf = (receipt: NonNullable<Awaited<ReturnType<typeof syncSnapshot>>["receipt"]>) => ({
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

export const statusCommand = (): Command =>
  answerEntity(
    annotate(new Command("status"), {
      effects: LOCAL_READ,
      examples: [`${IDENTITY.command} personal status`, `${IDENTITY.command} personal status --json`],
    }),
    "linkedin_sync_progress",
    LINKEDIN_SYNC_PROGRESS,
  )
    .summary("how far the sync is and the last whole sync, without calling LinkedIn")
    .description(
      "how far the sync is, in pages, and the last round that reached the store whole; reads only this computer",
    )
    .action(async function (this: Command) {
      const { env, profile } = contextOf(this)
      const account = recalledAccount(IDENTITY, PROVIDER.name, profile, env)?.account ?? null
      const last =
        account === null || !existsSync(storePath(env))
          ? undefined
          : await withStore(env, true, (store) => lastRoundOf(store, account))
      const round = account === null ? undefined : roundOf(checkpointFor(env, profile))
      const progress = progressOf({
        job: "sync",
        profile,
        ...(round
          ? { done: round.cursor.start, total: lengthOf(round.cursor), complete: false, updatedAt: round.updatedAt }
          : last
            ? { done: last.pages, total: last.pages, complete: !last.unsteady, updatedAt: last.at }
            : { done: 0, complete: false }),
      })
      const step: NextStep | undefined =
        account === null
          ? {
              kind: "command",
              step: "linkedin.session-start",
              command: "session start",
              args: {},
              why: "this profile is not signed in to LinkedIn",
              safe_to_auto_execute: false,
            }
          : round || !last
            ? syncStep({}, round ? "a round is in progress; sync goes on from where it stopped" : "nothing synced yet")
            : undefined
      renderAnswer(
        this,
        outputFor(this),
        itemOf(
          {
            ...progress,
            account,
            line: progressLine(progress),
            last_sync: last ?? null,
            coverage: COVERAGE,
          },
          step ? { next: [step] } : {},
        ),
      )
    })

import { existsSync } from "node:fs"
import { annotate } from "@wirecat/cli-base/commands"
import type { NextStep } from "@wirecat/cli-base/standards"
import {
  answerEntity,
  itemOf,
  LOCAL_READ,
  outputFor,
  progressLine,
  progressOf,
  recalledAccount,
  renderAnswer,
  storePath,
} from "@wirecat/cli-core"
import { Command } from "commander"
import * as v from "valibot"
import { CHANGES_EVERY, changesStateOf, liveCounts } from "../changes.js"
import { contextOf } from "../context.js"
import { IDENTITY } from "../identity.js"
import { PROVIDER } from "../provider.js"
import { checkpointFor, lastRoundOf, lengthOf, roundOf, SYNCED } from "../sync.js"
import { syncStep, withStore } from "./sync.js"

const COVERAGE =
  "LinkedIn's whole copy of your data as of the last sync: messages, connections, invitations and profile; " +
  "LinkedIn's copy can lag days behind, and messages of the last 28 days come sooner from its changelog"

const count = v.pipe(v.number(), v.integer(), v.minValue(0))
const text = v.string()

const LINKEDIN_SYNC_PROGRESS = v.strictObject({
  job: text,
  profile: text,
  done: count,
  total: v.nullable(count),
  remaining: v.nullable(count),
  state: v.picklist(["partial", "complete"]),
  updated_at: v.nullable(text),
  cursor_age_ms: v.nullable(count),
  account: v.nullable(text),
  line: text,
  last_sync: v.nullable(v.strictObject(SYNCED.entries)),
  coverage: text,
  changes: v.nullable(
    v.strictObject({
      read_at: v.nullable(text),
      next_read_at: v.nullable(text),
      since: v.nullable(text),
      fresh: count,
      unmatched: count,
    }),
  ),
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
      const context = contextOf(this)
      const { env, profile } = context
      const account = recalledAccount(IDENTITY, PROVIDER.name, profile, env)?.account ?? null
      const stored =
        account === null || !existsSync(storePath(env))
          ? undefined
          : await withStore(context, true, async (store) => {
              const round = await lastRoundOf(store, account)
              const state = await changesStateOf(store, account)
              const counts = await liveCounts(store, account, round?.whole ? round.round_started_at : undefined)
              return { round, state, counts }
            })
      const last = stored?.round
      const changes = stored && {
        read_at: stored.state.read_at ?? null,
        next_read_at:
          stored.state.read_at === undefined
            ? null
            : stored.state.more
              ? stored.state.read_at
              : new Date(Date.parse(stored.state.read_at) + CHANGES_EVERY).toISOString(),
        since: stored.state.since ?? null,
        fresh: stored.counts.live,
        unmatched: stored.counts.unmatched,
      }
      const round = account === null ? undefined : roundOf(checkpointFor(env, profile), account)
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
            line: round || last ? progressLine(progress) : `sync ${profile}: not started`,
            last_sync: last ?? null,
            coverage: COVERAGE,
            changes: changes ?? null,
          },
          step ? { next: [step] } : {},
        ),
      )
    })

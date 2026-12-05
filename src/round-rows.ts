import { createHash } from "node:crypto"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { writeSecurely } from "@wirecat/cli-base"
import type { LinkedinSnapshotPage } from "@wirecat/cli-core" // gitleaks:allow a type name, no id
import * as v from "valibot"

/**
 * Each row of a round as a short hash, per domain, with `:n` for the nth identical row as cli-core numbers them. The
 * same row in two rounds is the same key; no text is kept.
 */
export type RowKeys = Record<string, string[]>

export const rowKeysOf = (domains: readonly LinkedinSnapshotPage[]): RowKeys => {
  const keys: RowKeys = {}
  const seen = new Map<string, number>()
  for (const { snapshotDomain, snapshotData } of domains)
    for (const row of snapshotData) {
      const cells = Object.entries(row).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      const hash = createHash("sha256")
        .update(JSON.stringify([snapshotDomain, cells]))
        .digest("hex")
        .slice(0, 20)
      const nth = seen.get(hash) ?? 0
      seen.set(hash, nth + 1)
      const list = keys[snapshotDomain] ?? []
      list.push(nth === 0 ? hash : `${hash}:${nth}`)
      keys[snapshotDomain] = list
    }
  return keys
}

const SAVED = v.object({
  account: v.string(),
  round_started_at: v.string(),
  domains: v.record(v.string(), v.array(v.string())),
})

/**
 * The rows of the last whole round, beside the profile's checkpoint in its own state folder: lnkd's bookkeeping, not
 * the shared store's. cli-core's `account remove` deletes that folder.
 */
export const roundRows = (checkpoint: string) => {
  const file = join(dirname(checkpoint), "round-rows.json")
  return {
    file,
    read: (account: string, roundStartedAt: string | undefined): RowKeys | undefined => {
      if (roundStartedAt === undefined || !existsSync(file)) return undefined
      try {
        const saved = v.safeParse(SAVED, JSON.parse(readFileSync(file, "utf8")))
        return saved.success && saved.output.account === account && saved.output.round_started_at === roundStartedAt
          ? saved.output.domains
          : undefined
      } catch {
        return undefined
      }
    },
    write: (account: string, roundStartedAt: string, domains: RowKeys) =>
      writeSecurely(file, JSON.stringify({ account, round_started_at: roundStartedAt, domains }), 0o600),
    drop: () => rmSync(file, { force: true }),
  }
}

/** The domains where a row of the previous round is missing now, and how many rows each lost. */
export const missingRows = (previous: RowKeys, now: RowKeys): Record<string, number> => {
  const missing: Record<string, number> = {}
  for (const [domain, keys] of Object.entries(previous)) {
    const held = new Set(now[domain] ?? [])
    const gone = keys.filter((key) => !held.has(key)).length
    if (gone > 0) missing[domain] = gone
  }
  return missing
}

import { CliError, isCliError } from "@wirecat/cli-base"
import type { LinkedinSnapshotPage, ServiceApiCall } from "@wirecat/cli-core" // gitleaks:allow a type name, no id

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

const isRow = (value: unknown): value is Readonly<Record<string, string>> =>
  isRecord(value) && Object.values(value).every((cell) => typeof cell === "string")

export const isPage = (value: unknown): value is LinkedinSnapshotPage =>
  isRecord(value) &&
  typeof value.snapshotDomain === "string" &&
  Array.isArray(value.snapshotData) &&
  value.snapshotData.every(isRow)

const unreadable = (start: number, what: string) =>
  new CliError("invalid_response", `LinkedIn's snapshot page ${start} ${what}`, { reason: "snapshot.unreadable" })

/** One page as LinkedIn answered it: its domains and rows, and how many pages the whole snapshot has. */
export interface SnapshotPage {
  total: number
  domains: LinkedinSnapshotPage[]
}

/**
 * Page `start` of the member's snapshot, or `undefined` for LinkedIn's "No data found for this memberId", which its
 * docs name as the end. Every page carries `paging.total`, which the same docs say "may not fully reflect the total
 * number of pages to be retrieved as some data is retrieved through offline systems" (it matched the end, 46, in the
 * owner's capture of 2026-12-03).
 */
export const readPage = async (call: ServiceApiCall, start: number): Promise<SnapshotPage | undefined> => {
  let answer: unknown
  try {
    answer = await call("memberSnapshotData", {
      path: {},
      query: { q: "criteria", start: String(start) },
      headers: {},
      fields: {},
    })
  } catch (error) {
    if (isCliError(error) && error.details.reason === "snapshot.no-data") return undefined
    throw error
  }
  const elements = isRecord(answer) ? answer.elements : undefined
  if (!Array.isArray(elements) || !elements.every(isPage)) throw unreadable(start, "is not a list of domains and rows")
  const total = isRecord(answer) && isRecord(answer.paging) ? answer.paging.total : undefined
  if (typeof total !== "number" || !Number.isInteger(total) || total < 1)
    throw unreadable(start, "does not say how many pages the snapshot has")
  return { total, domains: elements }
}

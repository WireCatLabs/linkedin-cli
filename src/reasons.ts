import { defineReasons } from "@wirecat/cli-base/standards"
import { CORE_REASONS } from "@wirecat/cli-core"
import { NO_DATA } from "./linkedin/http.js"

/** cli-core's registry refuses a reason listed twice, and core adds reasons of its own over time; its entry wins. */
const CORE = new Set(CORE_REASONS.map((one) => one.reason))

const OWN: [reason: string, code: string, message: string][] = [
  ["session.expired", "authentication_error", "LinkedIn refused the token: it expired or was revoked"],
  ["session.token-refused", "authentication_error", "LinkedIn refused the token session start was given"],
  ["session.no-member", "authentication_error", "LinkedIn named no member for this token: no data portability consent"],
  ["snapshot.no-data", "not_found", NO_DATA],
  ["snapshot.not-enabled", "provider_unavailable", "LinkedIn has not enabled a new app's data yet; retry in hours"],
  ["snapshot.empty", "provider_error", "LinkedIn answered no snapshot page or no rows at all; nothing was changed"],
  ["snapshot.incomplete", "provider_error", "LinkedIn's snapshot is not whole: a blank page, no end, or pages lost"],
  ["snapshot.unsteady", "provider_error", "LinkedIn's page count changed or did not match where the pages ended"],
  ["snapshot.unreadable", "invalid_response", "LinkedIn's snapshot page is not a list of domains and rows"],
  ["sync.other-member", "authentication_error", "the token is another LinkedIn member's than the profile's"],
  ["linkedin.version-refused", "provider_error", "LinkedIn no longer serves the API version lnkd sends"],
]

export const REASONS = defineReasons(
  OWN.filter(([reason]) => !CORE.has(reason)).map(([reason, code, message]) => ({
    reason,
    code,
    message,
    details: [],
  })),
)

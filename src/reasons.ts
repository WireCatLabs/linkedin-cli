import { defineReasons } from "@wirecat/cli-base/standards"
import { CORE_REASONS } from "@wirecat/cli-core"

/** cli-core's registry refuses a reason listed twice, and core adds reasons of its own over time; its entry wins. */
const CORE = new Set(CORE_REASONS.map((one) => one.reason))

const OWN: [reason: string, code: string, message: string][] = [
  ["session.expired", "authentication_error", "LinkedIn refused the token: it expired or was revoked"],
  ["session.token-refused", "authentication_error", "LinkedIn refused the token session start was given"],
  ["session.no-member", "authentication_error", "LinkedIn named no member for this token: no data portability consent"],
  ["snapshot.no-data", "not_found", "LinkedIn has no snapshot page there: the pages ended, or the domain is empty"],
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

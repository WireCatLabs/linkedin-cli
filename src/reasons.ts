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
  ["snapshot.no-owner", "provider_error", "LinkedIn's snapshot names no owner, so no fresh message was replaced"],
  ["changes.not-enabled", "provider_unavailable", "LinkedIn has not enabled the changelog for this app yet"],
  ["changes.unreadable", "invalid_response", "LinkedIn's changelog answered no list of events"],
  ["changes.stuck", "provider_error", "more changelog events share one instant than LinkedIn's largest page holds"],
  ["changes.gap", "provider_error", "the copy may lack a change the changelog read refused or could not reach"],
  ["changes.more", "timeout", "the changelog has more changes than the run read; the next sync reads on"],
  ["snapshot.refused", "validation_error", "the store refused rows of the last snapshot round"],
  ["sync.running", "provider_unavailable", "another sync of this profile is running"],
  ["changes.failed", "provider_error", "the changelog read failed; the snapshot part of the sync still ran"],
  ["sync.other-member", "authentication_error", "the token is another LinkedIn member's than the profile's"],
  ["linkedin.version-refused", "provider_error", "LinkedIn no longer serves the API version lnkd sends"],
  ["session.posting-only", "authentication_error", "the profile holds a posting token, which cannot read your data"],
  ["session.not-posting", "authentication_error", "the profile holds a data portability token, which cannot post"],
  ["session.unreadable", "authentication_error", "the profile's saved sign-in cannot be read"],
  ["posts.access-denied", "permission_error", "LinkedIn refused the posting token: it lacks w_member_social"],
  ["posts.refused", "validation_error", "LinkedIn refused the post, the file or the delete; nothing was posted"],
  ["posts.unreadable", "invalid_response", "LinkedIn's answer to a posting request is not the documented shape"],
  ["posts.upload-host", "invalid_response", "LinkedIn answered an upload address on a host lnkd does not send to"],
  ["posts.video-failed", "validation_error", "LinkedIn could not process the video; nothing was posted"],
  ["posts.video-processing", "provider_error", "LinkedIn was still processing the video; nothing was posted"],
]

export const REASONS = defineReasons(
  OWN.filter(([reason]) => !CORE.has(reason)).map(([reason, code, message]) => ({
    reason,
    code,
    message,
    details: [],
  })),
)

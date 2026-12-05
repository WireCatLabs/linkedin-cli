import { CliError } from "@wirecat/cli-base"
import type { ManifestOperation } from "@wirecat/cli-base/codegen/runtime"
import type { OperationId } from "./manifest.js"

/**
 * The snapshot endpoint takes only version 202312 and answers any other with 426 NONEXISTENT_VERSION:
 * https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-snapshot-api
 * LinkedIn's REST APIs use Rest.li protocol 2.0:
 * https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/protocol-version
 */
export const LINKEDIN_VERSION = "202312"
export const LINKEDIN_HEADERS = { "linkedin-version": LINKEDIN_VERSION, "x-restli-protocol-version": "2.0.0" }

/**
 * Where a member removes an app's access to their data: Settings & Privacy, Data privacy, Permitted Services
 * (https://www.linkedin.com/help/linkedin/answer/a519947/third-party-applications-data-use).
 */
export const REVOKE_PAGE = "https://www.linkedin.com/psettings/permitted-services"

export const NO_DATA = "LinkedIn has no snapshot page there: the pages ended, or the domain is empty"

const NEW_TOKEN =
  "make a new token in LinkedIn's OAuth Token Generator (scope r_dma_portability_self_serve) and run session start again"

const SNAPSHOT: OperationId = "memberSnapshotData"

export const tokenExpired = (status = 401) =>
  new CliError("authentication_error", `LinkedIn refused the token: it expired or was revoked; ${NEW_TOKEN}`, {
    status,
    reason: "session.expired",
  })

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const endOfPages = (answer: unknown) =>
  isRecord(answer) && typeof answer.message === "string" && answer.message.startsWith("No data found")

/**
 * LinkedIn's refusals that mean more than their status. 401: the token expired (no refresh token exists) or was
 * revoked. 404 "No data found for this memberId" on a snapshot page: the pages ended. 426: the version
 * header is one LinkedIn no longer serves, which only a new lnkd fixes.
 */
export const linkedinFailure = (
  status: number,
  answer: unknown,
  operation: ManifestOperation,
): CliError | undefined => {
  if (status === 401) return tokenExpired(status)
  // Only LinkedIn's own words end the pages; any other 404 fails the run, which the next one repeats.
  if (status === 404 && operation.id === SNAPSHOT && endOfPages(answer))
    return new CliError("not_found", NO_DATA, {
      status,
      reason: "snapshot.no-data",
    })
  if (status === 426)
    return new CliError("provider_error", `LinkedIn no longer serves API version ${LINKEDIN_VERSION}; update lnkd`, {
      status,
      reason: "linkedin.version-refused",
    })
  return undefined
}

export const NOT_ENABLED =
  "LinkedIn took the token but refused its data: LinkedIn enables a new app's data some hours after you consent; " +
  "try again in a few hours"

/**
 * For a snapshot read after memberAuthorizations took the same token: a 401 on the first page is not an expiry. A new
 * app's data reads answer 401 for hours after the consent while memberAuthorizations already answers.
 */
export const syncFailure = (status: number, answer: unknown, operation: ManifestOperation): CliError | undefined =>
  status === 401 && operation.id === SNAPSHOT
    ? new CliError("provider_unavailable", NOT_ENABLED, { status, retryable: true, reason: "snapshot.not-enabled" })
    : linkedinFailure(status, answer, operation)

/**
 * A 401 while `session start` checks a token the owner just pasted is rarely an expiry: more often a token cut short,
 * one from another app or scope, or a member LinkedIn does not offer the API to.
 */
export const signInFailure = (status: number, answer: unknown, operation: ManifestOperation): CliError | undefined =>
  status === 401
    ? new CliError(
        "authentication_error",
        "LinkedIn refused this token: check that it is copied whole, made in the OAuth Token Generator for your app " +
          "with the scope r_dma_portability_self_serve, and that you are a member in the EEA or Switzerland, the only " +
          "members LinkedIn offers this API to",
        { status, reason: "session.token-refused" },
      )
    : linkedinFailure(status, answer, operation)

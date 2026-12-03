import type { ManifestOperation } from "@wirecat/cli-base/codegen/runtime"
import type { ServiceApiManifest } from "@wirecat/cli-core"

// LinkedIn publishes no OpenAPI or other machine-readable description of the DMA API, so the three reads are written
// here from its pages, in the shape cli-core's generator writes. `domain`, `start` (a page index, 404 past the end)
// and `count` (in LinkedIn's own sample next link, count=10):
// https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-snapshot-api
// `count` of the changelog (1 to 50, 10 advised), `startTime` (epoch milliseconds, inclusive), memberAuthorizations:
// https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-changelog-api

/**
 * LinkedIn's snapshot-domain page (updated 2026-08-26), case-sensitive:
 * https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/snapshot-domain
 * less EVENTS, LOGIN and EASYAPPLY_BLOCKING, which a third party found to answer 400 live, plus `Events`, which they
 * found to work in EVENTS' place, and WHATSAPP_NUMBERS, which they found live though the page does not list it
 * (https://github.com/activout/Activout.MemberData/blob/main/docs/api-findings.md), plus `login`: the live snapshot
 * of 2026-12-03 named the login domain in lower case, where the page's LOGIN answers 400. An enum, so a typo is
 * refused before it spends the member's daily quota.
 */
export const SNAPSHOT_DOMAINS = [
  "ADS_CLICKED",
  "MEMBER_FOLLOWING",
  "RICH_MEDIA",
  "SEARCHES",
  "INFERENCE_TAKEOUT",
  "ALL_COMMENTS",
  "CONTACTS",
  "RECEIPTS",
  "AD_TARGETING",
  "REGISTRATION",
  "REVIEWS",
  "ARTICLES",
  "PATENTS",
  "GROUPS",
  "COMPANY_FOLLOWS",
  "INVITATIONS",
  "PHONE_NUMBERS",
  "CONNECTIONS",
  "EMAIL_ADDRESSES",
  "JOB_POSTINGS",
  "JOB_APPLICATIONS",
  "JOB_SEEKER_PREFERENCES",
  "LEARNING",
  "INBOX",
  "SAVED_JOBS",
  "SAVED_JOB_ALERTS",
  "PROFILE",
  "SKILLS",
  "POSITIONS",
  "EDUCATION",
  "TEST_SCORES",
  "CAUSES_YOU_CARE_ABOUT",
  "PUBLICATIONS",
  "PROJECTS",
  "ORGANIZATIONS",
  "LANGUAGES",
  "HONORS",
  "COURSES",
  "CERTIFICATIONS",
  "RECOMMENDATIONS",
  "ENDORSEMENTS",
  "MEMBER_SHARE_INFO",
  "SECURITY_CHALLENGE_PIPE",
  "TRUSTED_GRAPH",
  "MARKETPLACE_ENGAGEMENTS",
  "MARKETPLACE_PROVIDERS",
  "MARKETPLACE_OPPORTUNITIES",
  "ACTOR_SAVE_ITEM",
  "JOB_APPLICANT_SAVED_ANSWERS",
  "TALENT_QUESTION_SAVED_RESPONSE",
  "PROFILE_SUMMARY",
  "ALL_LIKES",
  "ALL_VOTES",
  "RECEIPTS_LBP",
  "LEARNING_COACH_AI_TAKEOUT",
  "LEARNING_COACH_INBOX",
  "LEARNING_ROLEPLAY_INBOX",
  "VOLUNTEERING_EXPERIENCES",
  "ACCOUNT_HISTORY",
  "INSTANT_REPOSTS",
  "IDENTITY_CREDENTIALS_AND_ASSETS",
  "ADS_LAN",
  "PREMIUM_NOTES",
  "Events",
  "WHATSAPP_NUMBERS",
  "login",
] as const

export type OperationId = "memberAuthorizations" | "memberSnapshotData" | "memberChangeLogs"

const read = (
  operation: Omit<ManifestOperation, "id" | "binding" | "effect" | "tags"> & { id: OperationId; path: string },
): ManifestOperation => {
  const { path, ...rest } = operation
  return { ...rest, binding: { kind: "http", method: "GET", path }, effect: "read", tags: [] }
}

// One value, so it is the default: the command sends it when `--q` is left out, and refuses any other.
const finder = (value: string) =>
  ({
    name: "q",
    in: "query",
    required: true,
    description: `the finder, always ${value}`,
    schema: { type: "string", enum: [value], default: value },
  }) as const

const OPERATIONS = [
  read({
    id: "memberAuthorizations",
    command: "member-authorizations",
    path: "/memberAuthorizations",
    summary: "whose token it is: the member's id and when they consented",
    parameters: [finder("memberAndApplication")],
  }),
  read({
    id: "memberSnapshotData",
    command: "member-snapshot-data",
    path: "/memberSnapshotData",
    summary: "one page of the member's full data copy: one domain's rows, such as INBOX or CONNECTIONS",
    parameters: [
      finder("criteria"),
      {
        name: "domain",
        in: "query",
        required: false,
        description:
          "one snapshot domain, such as CONNECTIONS; left out, every domain's pages in turn, and start counts across them",
        schema: { type: "string", enum: SNAPSHOT_DOMAINS },
      },
      {
        name: "start",
        in: "query",
        required: false,
        description: "the page's index, from 0; past the last page LinkedIn answers 404",
        schema: { type: "integer", minimum: 0 },
      },
      {
        name: "count",
        in: "query",
        required: false,
        description: "the page size LinkedIn's own next link carries (10)",
        schema: { type: "integer", minimum: 1 },
      },
    ],
  }),
  read({
    id: "memberChangeLogs",
    command: "member-change-logs",
    path: "/memberChangeLogs",
    summary: "the member's changes of the last 28 days, since they consented",
    parameters: [
      finder("memberAndApplication"),
      {
        name: "count",
        in: "query",
        required: false,
        description: "events per page, 1 to 50; LinkedIn advises 10",
        schema: { type: "integer", minimum: 1, maximum: 50 },
      },
      {
        name: "startTime",
        in: "query",
        required: false,
        description: "the first event's time, in epoch milliseconds, inclusive",
        schema: { type: "integer", minimum: 0 },
      },
    ],
  }),
] as const satisfies readonly ManifestOperation[]

export const MANIFEST: ServiceApiManifest = {
  operations: OPERATIONS,
  servers: [{ url: "https://api.linkedin.com/rest" }],
  securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
  security: [{ bearer: [] }],
}

export const EXCLUDED = [
  {
    id: "memberAuthorizations.create",
    reason:
      "POST memberAuthorizations registers the member for change events; LinkedIn does that by itself, and lnkd only reads",
  },
]

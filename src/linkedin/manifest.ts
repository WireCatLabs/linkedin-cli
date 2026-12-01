import type { ManifestOperation } from "@wirecat/cli-base/codegen/runtime"
import type { ServiceApiManifest } from "@wirecat/cli-core"

// LinkedIn publishes no OpenAPI or other machine-readable description of the DMA API, so the three reads are written
// here from its pages, in the shape cli-core's generator writes. `domain` and `start` (a page index, 404 past the end):
// https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-snapshot-api
// `count` (1 to 50, 10 advised) and `startTime` (epoch milliseconds, inclusive), and memberAuthorizations:
// https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/shared/member-changelog-api

const read = (
  operation: Omit<ManifestOperation, "binding" | "effect" | "tags"> & { path: string },
): ManifestOperation => {
  const { path, ...rest } = operation
  return { ...rest, binding: { kind: "http", method: "GET", path }, effect: "read", tags: [] }
}

/**
 * The finder every DMA read names. It has one value, so it is the parameter's default: the command sends it when
 * `--q` is left out, and refuses any other value.
 */
const finder = (value: string) =>
  ({
    name: "q",
    in: "query",
    required: true,
    description: `the finder, always ${value}`,
    schema: { type: "string", enum: [value], default: value },
  }) as const

export const OPERATIONS = [
  read({
    id: "memberAuthorizations",
    command: "member-authorizations",
    path: "/memberAuthorizations",
    summary: "whose the token is: the member's id and when they consented",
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
        description: "one snapshot domain, such as CONNECTIONS; left out, every domain with data, one page each",
        schema: { type: "string" },
      },
      {
        name: "start",
        in: "query",
        required: false,
        description: "the page's index, from 0; past the last page LinkedIn answers 404",
        schema: { type: "integer", minimum: 0 },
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

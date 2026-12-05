import { SNAPSHOT_DOMAINS } from "../linkedin/manifest.js"
import { type Answer, fakePosting } from "./fake-posting.js"

// A strict fake of LinkedIn's three DMA reads and of posting (fake-posting.ts), shaped after the owner's live capture
// of 2026-12-03 (paging, one domain per page, the 404 end, the snapshot's 401 before LinkedIn enables the data) and LinkedIn's pages where the capture
// saw nothing. It refuses what LinkedIn refuses, so a name typed from memory fails a test. Invented people at
// acme-test.org only (WC-TEST-8).

/** Spelled so gitleaks lets it through; never a real token. */
export const FAKE_TOKEN = "wirecatfake0token42"
export const FAKE_MEMBER = "urn:li:person:fAkE0mEmBeR"
/** A token of the second app, Share on LinkedIn with OpenID Connect: it posts and reads no data (FIND-2997). */
export const FAKE_POST_TOKEN = "wirecatfake0poster42"
export const FAKE_POSTER_SUB = "fAkE0pOsTeR"
export const FAKE_AUTHOR = `urn:li:person:${FAKE_POSTER_SUB}`
const HOST = "api.linkedin.com"
const UPLOAD_HOST = "www.linkedin.com"
const VERSION = "202312"

type Row = Readonly<Record<string, string>>
export interface SnapshotPage {
  domain: string
  rows: readonly Row[]
}

export interface FakeCall {
  host: string
  method: string
  path: string
  query: Record<string, string>
  headers: Record<string, string>
  /** A JSON body, parsed. */
  json?: unknown
  /** The size of a body that is not JSON: an uploaded file or part. */
  bytes?: number
}

export interface FakeOptions {
  /** As for a token with no portability consent. */
  noMember?: boolean
  /** The member memberAuthorizations names, as for a token of another member. */
  member?: string
  failWith?: number
  /** `Retry-After` in seconds, once. */
  throttleOnce?: number
  /** As in the first hours after a new app's consent: memberAuthorizations answers, the data reads answer 401. */
  dataNotEnabled?: boolean
  /**
   * The snapshot's pages, in LinkedIn's order; `[]` answers the 404 at start=0. A list is a page of several elements,
   * which LinkedIn's documentation allows though the capture saw one per page.
   */
  pages?: readonly (SnapshotPage | readonly SnapshotPage[])[]
  /** `paging.total` other than the number of pages, as a snapshot that changes or ends early would answer. */
  total?: number
  /** Past the last page, 200 with no elements instead of LinkedIn's 404. */
  emptyPastEnd?: boolean
  /** Past the last page, the last page again for ever instead of LinkedIn's 404. */
  endless?: boolean
  /** At this page index, a 404 without LinkedIn's "No data found" message, as a fault on LinkedIn's side would give. */
  strayNotFoundAt?: number
  /** From this page index on, the snapshot answers 401, as when the token expires partway. */
  expiresAt?: number
  /** The host of the upload addresses the image and video uploads answer, as a LinkedIn that moved them would. */
  uploadHost?: string
  /**
   * A post that carries a video answers this, as a video LinkedIn has not finished processing may: not tried live, where
   * lnkd's wait for AVAILABLE came first, but a token that may not read the status still posts at once.
   */
  videoNotReady?: boolean
  /** A video's status reads PROCESSING this many times before it is AVAILABLE. */
  videoProcessing?: number
  /** A video's processing ends PROCESSING_FAILED instead of AVAILABLE. */
  videoFails?: boolean
  /** A video's status read answers 403, as for a token that may not read it. */
  videoStatusDenied?: boolean
  /** The changelog's events, in any order: answered in `processedAt` order from `startTime` on, inclusive. */
  changes?: readonly ChangeEvent[]
  /** The changelog alone answers this status, as when LinkedIn throttles it or has not enabled it yet. */
  changesFailWith?: number
}

/**
 * A Member Changelog event as LinkedIn's messages page documents it and the owner's capture of 2026-12-03 showed it:
 * no `processedActivity`, empty sibling lists, `paging.total` 0.
 */
export interface ChangeEvent {
  id: number
  capturedAt: number
  processedAt: number
  owner: string
  actor: string
  resourceName: string
  resourceId: string
  method: "CREATE" | "UPDATE" | "PARTIAL_UPDATE" | "DELETE"
  activity: Record<string, unknown>
  activityId: string
  activityStatus: "SUCCESS" | "FAILURE" | "SUCCESSFUL_REPLAY"
  siblingActivities: unknown[]
  parentSiblingActivities: unknown[]
}

export const THREAD_URN = (id: string) => `urn:li:messagingThread:${id}`

/**
 * A message event: outbound when `author` is the member, as LinkedIn tells direction by `actor`. `at` is the capture
 * time; `processedAt` defaults to it.
 */
export const messageEvent = ({
  id,
  resourceId = `2-fake-message-${id}`,
  at,
  processedAt = at,
  author = FAKE_MEMBER,
  thread = "2-fake-conversation-1",
  text,
  method = "CREATE",
  status = "SUCCESS",
  activityId = `fake-activity-${id}`,
}: {
  id: number
  resourceId?: string
  at: number
  processedAt?: number
  author?: string
  thread?: string
  text?: string
  method?: ChangeEvent["method"]
  status?: ChangeEvent["activityStatus"]
  activityId?: string
}): ChangeEvent => ({
  id,
  capturedAt: at,
  processedAt,
  owner: FAKE_MEMBER,
  actor: author,
  resourceName: "messages",
  resourceId,
  method,
  activity:
    method === "DELETE"
      ? {}
      : {
          $URN: `urn:li:messagingMessage:${resourceId}`,
          author,
          owner: author,
          thread: THREAD_URN(thread),
          createdAt: at,
          deliveredAt: at,
          content: { format: "TEXT", fallback: text ?? "" },
        },
  activityId,
  activityStatus: status,
  siblingActivities: [],
  parentSiblingActivities: [],
})

const person = (first: string, last: string, slug: string) => ({
  "First Name": first,
  "Last Name": last,
  URL: `https://www.linkedin.com/in/${slug}`,
  "Email Address": `${slug}@acme-test.org`,
  Company: "Acme Test",
  Position: "Engineer",
  "Connected On": "02 Jan 2026",
})

const message = (from: string, slug: string, content: string, date: string) => ({
  "CONVERSATION ID": "2-fake-conversation-1",
  "CONVERSATION TITLE": "",
  FROM: from,
  "SENDER PROFILE URL": `https://www.linkedin.com/in/${slug}`,
  TO: "Test Owner",
  "RECIPIENT PROFILE URLS": "https://www.linkedin.com/in/acme-test-owner",
  DATE: date,
  SUBJECT: "",
  CONTENT: content,
  FOLDER: "INBOX",
  ATTACHMENTS: "",
})

const HELLO = message("Anna Testova", "acme-test-person-1", "Hello from the fake", "2026-01-03 10:00:00 UTC")

/**
 * As the capture: `login` first and in lower case, a domain the archive has no file for, INBOX over two pages with
 * one row sent twice (LinkedIn's copy holds such pairs), PROFILE with every column of the capture.
 */
export const SNAPSHOT: readonly SnapshotPage[] = [
  {
    domain: "login",
    rows: [
      {
        "Login Date": "2026-01-05 08:00:00 UTC",
        "IP Address": "192.0.2.1",
        "User Agent": "acme-test-browser",
        "Login Type": "WEB",
      },
    ],
  },
  { domain: "SKILLS", rows: [{ Name: "Testing" }] },
  {
    domain: "PROFILE",
    rows: [
      {
        "First Name": "Test",
        "Last Name": "Owner",
        "Maiden Name": "",
        Address: "",
        "Birth Date": "",
        Headline: "Engineer at Acme Test",
        Summary: "",
        Industry: "",
        "Zip Code": "",
        "Geo Location": "",
        "Twitter Handles": "",
        Websites: "",
        "Instant Messengers": "",
      },
    ],
  },
  {
    domain: "INVITATIONS",
    rows: [
      {
        From: "Cara Probe",
        To: "Test Owner",
        "Sent At": "01/04/26, 9:00 AM",
        Message: "Let us connect",
        Direction: "INCOMING",
        inviterProfileUrl: "https://www.linkedin.com/in/acme-test-person-3",
        inviteeProfileUrl: "https://www.linkedin.com/in/acme-test-owner",
      },
    ],
  },
  { domain: "INBOX", rows: [HELLO, HELLO] },
  {
    domain: "INBOX",
    rows: [
      message("Ben Sample", "acme-test-person-2", "A job at Acme Test?", "2026-01-04 11:00:00 UTC"),
      {
        ...message("Test Owner", "acme-test-owner", "Thanks, Anna", "2026-01-05 12:00:00 UTC"),
        TO: "Anna Testova",
        "RECIPIENT PROFILE URLS": "https://www.linkedin.com/in/acme-test-person-1",
      },
      HELLO,
    ],
  },
  // As the capture's ENDORSEMENTS and RECOMMENDATIONS: a table the archive has no mapping for, over two pages.
  { domain: "ENDORSEMENTS", rows: [{ "Skill Name": "Testing", "Endorser First Name": "Anna" }] },
  { domain: "ENDORSEMENTS", rows: [{ "Skill Name": "Probing", "Endorser First Name": "Ben" }] },
  {
    domain: "CONNECTIONS",
    rows: [person("Anna", "Testova", "acme-test-person-1"), person("Ben", "Sample", "acme-test-person-2")],
  },
]

const KNOWN_DOMAINS = new Set<string>(SNAPSHOT_DOMAINS)

const NO_DATA: Answer = { status: 404, body: { code: "", message: "No data found for this memberId.", status: 404 } }
const NOT_ENABLED: Answer = { status: 401, body: { message: "You are not authorized to call this API", status: 401 } }
const EXPIRED: Answer = { status: 401, body: { code: "EXPIRED_ACCESS_TOKEN", message: "Expired token", status: 401 } }
const isOne = (page: SnapshotPage | readonly SnapshotPage[]): page is SnapshotPage => !Array.isArray(page)
// Assumed: the capture saw no 400, so its body and code are LinkedIn's usual error shape.
const badRequest = (message: string): Answer => ({ status: 400, body: { code: "BAD_REQUEST", message, status: 400 } })

// As the capture's next link: q=criteria&start=1&count=10; where `domain` goes in it is assumed.
const pagingLinks = (start: number, domain: string | undefined, more: boolean) => {
  const href = (at: number) =>
    `/rest/memberSnapshotData?q=criteria${domain === undefined ? "" : `&domain=${domain}`}&start=${at}&count=10`
  return [
    ...(start > 0 ? [{ type: "application/json", rel: "prev", href: href(start - 1) }] : []),
    ...(more ? [{ type: "application/json", rel: "next", href: href(start + 1) }] : []),
  ]
}

export const fakeLinkedIn = (options: FakeOptions = {}) => {
  const calls: FakeCall[] = []
  const refusals: string[] = []
  const snapshot = options.pages ?? SNAPSHOT
  let throttle = options.throttleOnce

  const unknownParameter = (query: Record<string, string>, allowed: readonly string[]) =>
    Object.keys(query).find((key) => !allowed.includes(key))

  const routes: Record<string, (call: FakeCall) => Answer> = {
    "/rest/memberAuthorizations": ({ query }) => {
      const unknown = unknownParameter(query, ["q"])
      if (unknown) return badRequest(`Unknown query parameter ${unknown}`)
      if (query.q !== "memberAndApplication") return badRequest("Invalid finder")
      return {
        status: 200,
        body: {
          elements: options.noMember
            ? []
            : [
                {
                  memberComplianceAuthorizationKey: {
                    developerApplication: "urn:li:developerApplication:424242",
                    member: options.member ?? FAKE_MEMBER,
                  },
                  regulatedAt: 1767225600000,
                  memberComplianceScopes: ["DMA"],
                },
              ],
        },
      }
    },
    "/rest/memberSnapshotData": ({ query }) => {
      const unknown = unknownParameter(query, ["q", "domain", "start", "count"])
      if (unknown) return badRequest(`Unknown query parameter ${unknown}`)
      if (query.q !== "criteria") return badRequest("Invalid finder")
      if (query.domain !== undefined && !KNOWN_DOMAINS.has(query.domain))
        return badRequest(`Invalid snapshot domain ${query.domain}`)
      if (query.start !== undefined && !/^\d+$/.test(query.start)) return badRequest("Invalid start")
      if (options.dataNotEnabled) return NOT_ENABLED
      const start = Number(query.start ?? 0)
      if (options.expiresAt !== undefined && start >= options.expiresAt) return EXPIRED
      const pages: (readonly SnapshotPage[])[] =
        query.domain === undefined
          ? snapshot.map((page) => (isOne(page) ? [page] : page))
          : snapshot
              .flatMap((page) => (isOne(page) ? [page] : page))
              .flatMap((one) => (one.domain === query.domain ? [[one]] : []))
      if (start === options.strayNotFoundAt) return { status: 404, body: { message: "Not Found", status: 404 } }
      const page = pages[start] ?? (options.endless ? pages.at(-1) : undefined)
      const total = options.total ?? pages.length
      if (!page && !(options.emptyPastEnd && start >= pages.length)) return NO_DATA
      return {
        status: 200,
        body: {
          paging: { start, count: 10, links: pagingLinks(start, query.domain, start + 1 < total), total },
          elements: (page ?? []).map(({ domain, rows }) => ({ snapshotDomain: domain, snapshotData: rows })),
        },
      }
    },
    "/rest/memberChangeLogs": ({ query }) => {
      const unknown = unknownParameter(query, ["q", "count", "startTime"])
      if (unknown) return badRequest(`Unknown query parameter ${unknown}`)
      if (query.q !== "memberAndApplication") return badRequest("Invalid finder")
      const count = query.count === undefined ? 10 : Number(query.count)
      if (!Number.isInteger(count) || count < 1 || count > 50)
        return badRequest("count must be between 1 and 50; 10 is recommended")
      if (query.startTime !== undefined && !/^\d+$/.test(query.startTime)) return badRequest("Invalid startTime")
      if (options.dataNotEnabled) return NOT_ENABLED
      if (options.changesFailWith)
        return {
          status: options.changesFailWith,
          body: { code: "SCRIPTED", message: "scripted", status: options.changesFailWith },
        }
      const from = Number(query.startTime ?? 0)
      const elements = [...(options.changes ?? [])]
        .sort((a, b) => a.processedAt - b.processedAt)
        .filter(({ processedAt }) => processedAt >= from)
        .slice(0, count)
      // The capture's total was 0 beside three elements: LinkedIn's total here counts nothing.
      return { status: 200, body: { paging: { start: 0, count, links: [], total: 0 }, elements } }
    },
  }

  const posting = fakePosting({
    author: FAKE_AUTHOR,
    ...(options.uploadHost ? { uploadHost: options.uploadHost } : {}),
    ...(options.videoNotReady ? { videoNotReady: true } : {}),
    ...(options.videoProcessing ? { videoProcessing: options.videoProcessing } : {}),
    ...(options.videoFails ? { videoFails: true } : {}),
    ...(options.videoStatusDenied ? { videoStatusDenied: true } : {}),
  })
  let failNext: number | undefined
  let loseNext = false

  /** A throttle or a scripted failure, after the token and the version were checked, as before posting existed. */
  const scripted = (): Answer | undefined => {
    if (throttle !== undefined) {
      const seconds = throttle
      throttle = undefined
      // The 429 is documented; the capture saw none, so its body and code are assumed.
      return {
        status: 429,
        body: { code: "TOO_MANY_REQUESTS", message: "Too many requests", status: 429 },
        headers: { "retry-after": `${seconds}` },
      }
    }
    if (options.failWith)
      return { status: options.failWith, body: { code: "SCRIPTED", message: "scripted", status: options.failWith } }
    return undefined
  }

  const postingReply = (call: FakeCall, token: string): Answer => {
    // posts-api: a token without w_member_social is refused. A data portability token has no openid scope either, so
    // its /v2/userinfo is assumed to answer the same.
    if (token !== FAKE_POST_TOKEN)
      return { status: 403, body: { code: "ACCESS_DENIED", message: "Not enough permissions", status: 403 } }
    const refused = posting.versioned(call) ?? scripted()
    if (refused) return refused
    if (call.path === "/v2/userinfo") return call.method === "GET" ? posting.userinfo() : badRequest("Unknown endpoint")
    return posting.api(call) ?? badRequest(`Unknown endpoint ${call.method} ${call.path}`)
  }

  const reply = (call: FakeCall): Answer => {
    const token = call.headers.authorization?.replace(/^Bearer /, "")
    // Assumed: the capture saw no expired or wrong token, so this body is LinkedIn's usual error shape.
    if (token !== FAKE_TOKEN && token !== FAKE_POST_TOKEN)
      return { status: 401, body: { code: "INVALID_ACCESS_TOKEN", message: "Invalid access token", status: 401 } }
    if (posting.isApi(call.path)) return postingReply(call, token)
    // Live: the posting app's token is refused by memberAuthorizations (FIND-2997).
    if (token === FAKE_POST_TOKEN)
      return { status: 403, body: { code: "ACCESS_DENIED", message: "Not enough permissions", status: 403 } }
    // Documented for memberSnapshotData only; assumed for the other two reads: the capture always sent the header.
    if (call.headers["linkedin-version"] !== VERSION)
      return {
        status: 426,
        body: { code: "NONEXISTENT_VERSION", message: "Requested version is not active", status: 426 },
      }
    const answered = scripted()
    if (answered) return answered
    const route = routes[call.path]
    if (!route || call.method !== "GET") return badRequest(`Unknown endpoint ${call.method} ${call.path}`)
    return route(call)
  }

  const bodyOf = (body: RequestInit["body"]): Pick<FakeCall, "json" | "bytes"> => {
    if (typeof body === "string") {
      try {
        return { json: JSON.parse(body) }
      } catch {
        return { bytes: Buffer.byteLength(body) }
      }
    }
    if (body instanceof ArrayBuffer) return { bytes: body.byteLength }
    if (ArrayBuffer.isView(body)) return { bytes: body.byteLength }
    return {}
  }

  const fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input)
    const headers = new Headers(input instanceof Request ? input.headers : init.headers)
    const call: FakeCall = {
      host: url.host,
      method: init.method ?? (input instanceof Request ? input.method : "GET"),
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(headers.entries()),
      ...bodyOf(init.body),
    }
    calls.push(call)
    if (url.host !== HOST && url.host !== UPLOAD_HOST) throw new TypeError("fetch failed")
    const scripted = failNext
    failNext = undefined
    const answered: Answer =
      scripted !== undefined
        ? { status: scripted, body: { code: "SCRIPTED", message: "scripted", status: scripted } }
        : url.host === UPLOAD_HOST
          ? posting.upload(call)
          : reply(call)
    if (answered.status === 400) refusals.push(JSON.stringify(answered.body))
    if (loseNext && scripted === undefined) {
      loseNext = false
      throw new TypeError("fetch failed: the connection closed before the answer")
    }
    const empty = answered.body === "" || answered.status === 204
    return new Response(empty ? null : JSON.stringify(answered.body), {
      status: answered.status,
      headers: { ...(empty ? {} : { "content-type": "application/json" }), ...answered.headers },
    })
  }

  return {
    fetch: fetch as typeof globalThis.fetch,
    calls,
    refusals,
    /** The posts out on the fake LinkedIn now, by URN, as their bodies were sent. */
    posts: posting.posts,
    /** The next request is answered with this status and does nothing. */
    failNext: (status: number) => {
      failNext = status
    },
    /** The next request does what it asks, and its answer is lost, as a dropped connection loses it. */
    loseNextAnswer: () => {
      loseNext = true
    },
  }
}

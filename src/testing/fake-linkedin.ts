// A strict fake of LinkedIn's three DMA reads (research.md FIND-2971), from LinkedIn's pages and a third party's
// findings until the owner's live capture corrects them. It refuses what LinkedIn refuses, so a name typed from memory
// fails a test. Invented people at acme-test.org only (WC-TEST-8).

/** Spelled so gitleaks lets it through; never a real token. */
export const FAKE_TOKEN = "wirecatfake0token42"
export const FAKE_MEMBER = "urn:li:person:fAkE0mEmBeR"
const HOST = "api.linkedin.com"
const VERSION = "202312"

export type Row = Readonly<Record<string, string>>

export interface FakeCall {
  method: string
  path: string
  query: Record<string, string>
  headers: Record<string, string>
}

interface Answer {
  status: number
  body: unknown
  headers?: Record<string, string>
}

export interface FakeOptions {
  /** Each domain's pages, in order; one page is one element of rows. A domain with `[]` is known and empty. */
  domains?: Readonly<Record<string, readonly (readonly Row[])[]>>
  /** `memberAuthorizations` answers with no element, as for a token with no portability consent. */
  noMember?: boolean
  /** Every request with a valid token is answered with this status. */
  failWith?: number
  /** The first request answers 429 with this `Retry-After`, in seconds; the next ones are answered. */
  throttleOnce?: number
}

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
  "RECIPIENT PROFILE URLS": "https://www.linkedin.com/in/test-owner",
  DATE: date,
  SUBJECT: "",
  CONTENT: content,
  FOLDER: "INBOX",
})

/** A small member: a profile, two connections, and an inbox of two pages. */
export const FAKE_DOMAINS: Readonly<Record<string, readonly (readonly Row[])[]>> = {
  PROFILE: [
    [
      {
        "First Name": "Test",
        "Last Name": "Owner",
        Headline: "Engineer at Acme Test",
        "Zip Code": "",
        Websites: "",
      },
    ],
  ],
  CONNECTIONS: [[person("Anna", "Testova", "anna-testova"), person("Ben", "Sample", "ben-sample")]],
  INBOX: [
    [message("Anna Testova", "anna-testova", "Hello from the fake", "2026-01-03 10:00:00 UTC")],
    [message("Ben Sample", "ben-sample", "A job at Acme Test?", "2026-01-04 11:00:00 UTC")],
  ],
  INVITATIONS: [],
}

// The domains LinkedIn lists (snapshot-domain page), as far as these tests need them, plus `Events`, which a third
// party found to work live where the listed `EVENTS` answers 400.
const KNOWN_DOMAINS = new Set([
  "PROFILE",
  "CONNECTIONS",
  "INBOX",
  "INVITATIONS",
  "ARTICLES",
  "MEMBER_SHARE_INFO",
  "ALL_COMMENTS",
  "Events",
])

const NO_DATA: Answer = { status: 404, body: { message: "No data found for this memberId.", status: 404 } }
const badRequest = (message: string): Answer => ({ status: 400, body: { message, status: 400 } })

const pagesOf = (domains: FakeOptions["domains"] & object, domain: string | undefined) =>
  domain === undefined
    ? Object.entries(domains).flatMap(([name, pages]) => pages.map((rows) => ({ domain: name, rows })))
    : (domains[domain] ?? []).map((rows) => ({ domain, rows }))

const pagingLinks = (start: number, domain: string | undefined, more: boolean) => {
  const href = (at: number) =>
    `/rest/memberSnapshotData?q=criteria${domain === undefined ? "" : `&domain=${domain}`}&start=${at}`
  return [
    ...(start > 0 ? [{ type: "application/json", rel: "prev", href: href(start - 1) }] : []),
    ...(more ? [{ type: "application/json", rel: "next", href: href(start + 1) }] : []),
  ]
}

/** LinkedIn's API, answering through `fetch`. `calls` holds every request; `refusals` every one it turned away. */
export const fakeLinkedIn = (options: FakeOptions = {}) => {
  const domains = options.domains ?? FAKE_DOMAINS
  const calls: FakeCall[] = []
  const refusals: string[] = []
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
                    member: FAKE_MEMBER,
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
      const start = Number(query.start ?? 0)
      const pages = pagesOf(domains, query.domain)
      const page = pages[start]
      if (!page) return NO_DATA
      return {
        status: 200,
        body: {
          paging: {
            start,
            count: 10,
            links: pagingLinks(start, query.domain, start + 1 < pages.length),
            total: pages.length,
          },
          elements: [{ snapshotDomain: page.domain, snapshotData: page.rows }],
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
      return { status: 200, body: { paging: { start: 0, count, links: [] }, elements: [] } }
    },
  }

  const reply = (call: FakeCall): Answer => {
    if (call.headers.authorization !== `Bearer ${FAKE_TOKEN}`)
      return { status: 401, body: { code: "INVALID_ACCESS_TOKEN", message: "Invalid access token", status: 401 } }
    if (call.headers["linkedin-version"] !== VERSION)
      return {
        status: 426,
        body: { code: "NONEXISTENT_VERSION", message: "Requested version is not active", status: 426 },
      }
    if (throttle !== undefined) {
      const seconds = throttle
      throttle = undefined
      return {
        status: 429,
        body: { message: "Too many requests", status: 429 },
        headers: { "retry-after": `${seconds}` },
      }
    }
    if (options.failWith) return { status: options.failWith, body: { message: "scripted", status: options.failWith } }
    const route = routes[call.path]
    if (!route || call.method !== "GET") return badRequest(`Unknown endpoint ${call.method} ${call.path}`)
    return route(call)
  }

  const fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input)
    const headers = new Headers(input instanceof Request ? input.headers : init.headers)
    const call: FakeCall = {
      method: init.method ?? (input instanceof Request ? input.method : "GET"),
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(headers.entries()),
    }
    calls.push(call)
    if (url.host !== HOST) throw new TypeError("fetch failed")
    const answered = reply(call)
    if (answered.status === 400) refusals.push(JSON.stringify(answered.body))
    return new Response(JSON.stringify(answered.body), {
      status: answered.status,
      headers: { "content-type": "application/json", ...answered.headers },
    })
  }

  return { fetch: fetch as typeof globalThis.fetch, calls, refusals }
}

import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, expect, it } from "vitest"
import { fakeLinkedIn, SNAPSHOT } from "./testing/fake-linkedin.js"
import { runCli } from "./testing/harness.js"

const configDir = process.env.WCLNKD_CONFIG_DIR
if (!configDir) throw new Error("WCLNKD_CONFIG_DIR is unset: the test setup must give every run its own folder")
const configFile = join(configDir, "config.json")
afterEach(() => rmSync(configFile, { force: true }))

const VERSIONED = expect.objectContaining({
  "linkedin-version": "202312",
  authorization: expect.stringMatching(/^Bearer /),
})

it("api list offers the three DMA reads and nothing that writes", async () => {
  const listed = await runCli(["api", "list", "--json"])
  expect(listed.code).toBe(0)
  const text = JSON.stringify(listed.json())
  for (const command of ["member-authorizations", "member-snapshot-data", "member-change-logs"])
    expect(text).toContain(command)
  expect(text).not.toMatch(/"(write|destructive)"/)
})

it("api member-authorizations sends the finder, the version and the token, and answers LinkedIn's element", async () => {
  const service = fakeLinkedIn()
  const ran = await runCli(["personal", "api", "member-authorizations", "--json"], { service })
  expect(ran.code).toBe(0)
  expect(JSON.stringify(ran.json())).toContain("urn:li:person:")
  expect(service.calls).toEqual([
    expect.objectContaining({
      path: "/rest/memberAuthorizations",
      query: { q: "memberAndApplication" },
      headers: VERSIONED,
    }),
  ])
  expect(service.refusals).toEqual([])
})

it("api member-snapshot-data reads one page by its index, and past the last one is snapshot.no-data", async () => {
  const service = fakeLinkedIn()
  const second = await runCli(
    ["personal", "api", "member-snapshot-data", "--domain", "INBOX", "--start", "1", "--json"],
    {
      service,
    },
  )
  expect(second.code).toBe(0)
  expect(JSON.stringify(second.json())).toContain("A job at Acme Test?")
  expect(service.calls.at(-1)).toMatchObject({ query: { q: "criteria", domain: "INBOX", start: "1" } })
  const past = await runCli(
    ["personal", "api", "member-snapshot-data", "--domain", "INBOX", "--start", "2", "--json"],
    {
      service,
    },
  )
  expect(past.json()).toMatchObject({ error: { code: "not_found", reason: "snapshot.no-data" } })
  const counted = await runCli(
    ["personal", "api", "member-snapshot-data", "--domain", "PROFILE", "--count", "10", "--json"],
    { service },
  )
  expect(counted.code).toBe(0)
  expect(service.calls.at(-1)).toMatchObject({ query: { q: "criteria", domain: "PROFILE", count: "10" } })
  expect(service.refusals).toEqual([])
})

it("api member-snapshot-data without a domain walks every domain's pages in turn, start counting across them", async () => {
  const service = fakeLinkedIn()
  const domains: string[] = []
  for (let start = 0; start < 10; start++) {
    const ran = await runCli(["personal", "api", "member-snapshot-data", "--start", String(start), "--json"], {
      service,
    })
    if (ran.code !== 0) {
      expect(ran.json()).toMatchObject({ error: { reason: "snapshot.no-data" } })
      break
    }
    domains.push(JSON.stringify(ran.json()).match(/"snapshotDomain":"(\w+)"/)?.[1] ?? "")
  }
  expect(domains).toEqual(SNAPSHOT.map(({ domain }) => domain))
})

it("a domain LinkedIn does not take is refused before anything is sent", async () => {
  const service = fakeLinkedIn()
  for (const domain of ["EVENTS", "inbox", "LOGIN"]) {
    const ran = await runCli(["personal", "api", "member-snapshot-data", "--domain", domain, "--json"], { service })
    expect(ran.code).toBe(2)
    expect(ran.json()).toMatchObject({ error: { code: "validation_error" } })
  }
  expect(service.calls).toEqual([])
  const known = await runCli(["personal", "api", "member-snapshot-data", "--domain", "Events", "--json"], { service })
  expect(known.json()).toMatchObject({ error: { reason: "snapshot.no-data" } })
  const login = await runCli(["personal", "api", "member-snapshot-data", "--domain", "login", "--json"], { service })
  expect(login.code).toBe(0)
})

it("a page index below 0 or a count outside LinkedIn's 1 to 50 is refused before anything is sent", async () => {
  const service = fakeLinkedIn()
  for (const argv of [
    ["member-snapshot-data", "--start=-1"],
    ["member-change-logs", "--count", "0"],
    ["member-change-logs", "--count", "51"],
  ])
    expect((await runCli(["personal", "api", ...argv, "--json"], { service })).code).toBe(2)
  expect(service.calls).toEqual([])
  const fine = await runCli(["personal", "api", "member-change-logs", "--count", "10", "--json"], { service })
  expect(fine.code).toBe(0)
  expect(service.calls).toEqual([expect.objectContaining({ query: { q: "memberAndApplication", count: "10" } })])
})

it("a version LinkedIn no longer serves is linkedin.version-refused, not a sign-in problem", async () => {
  const service = fakeLinkedIn({ failWith: 426 })
  const ran = await runCli(["personal", "api", "member-authorizations", "--json"], { service })
  expect(ran.json()).toMatchObject({ error: { code: "provider_error", reason: "linkedin.version-refused" } })
})

it("a profile that denies a read is refused before any request", async () => {
  mkdirSync(join(configFile, ".."), { recursive: true })
  writeFileSync(
    configFile,
    JSON.stringify({ profiles: { personal: { permissions: { "api.member-snapshot-data": "deny" } } } }),
  )
  const service = fakeLinkedIn()
  const ran = await runCli(["personal", "api", "member-snapshot-data", "--json"], { service })
  expect(ran.json()).toMatchObject({ error: { code: "permission_error" } })
  expect(service.calls).toEqual([])
})

it("LinkedIn's 429 is waited out for its Retry-After, with no real wait, and the read then answers", async () => {
  const service = fakeLinkedIn({ throttleOnce: 7 })
  const waits: number[] = []
  const ran = await runCli(["personal", "api", "member-authorizations", "--json"], {
    service,
    sleep: async (ms) => {
      waits.push(ms)
    },
  })
  expect(ran.code).toBe(0)
  expect(service.calls).toHaveLength(2)
  expect(waits).toContain(7000)
})

it("api show names the version every read sends, and why the write LinkedIn offers is left out", async () => {
  const shown = await runCli(["api", "show", "member-snapshot-data", "--json"])
  expect(shown.json().item).toMatchObject({ linkedin_version: "202312" })
  const left = await runCli(["api", "show", "memberAuthorizations.create", "--json"])
  expect(JSON.stringify(left.json())).toContain("only reads")
})

it("each finder sends its one value, and refuses any other before sending", async () => {
  const service = fakeLinkedIn()
  for (const [command, value] of [
    ["member-authorizations", "memberAndApplication"],
    ["member-snapshot-data", "criteria"],
    ["member-change-logs", "memberAndApplication"],
  ] as const) {
    expect((await runCli(["personal", "api", command, "--q", value, "--json"], { service })).code).toBe(0)
    expect((await runCli(["personal", "api", command, "--q", "other", "--json"], { service })).code).toBe(2)
  }
  expect(service.calls.map((call) => call.query.q)).toEqual([
    "memberAndApplication",
    "criteria",
    "memberAndApplication",
  ])
})

it("api member-change-logs --start-time sends epoch milliseconds as LinkedIn takes them", async () => {
  const service = fakeLinkedIn()
  const ran = await runCli(["personal", "api", "member-change-logs", "--start-time", "1767225600000", "--json"], {
    service,
  })
  expect(ran.code).toBe(0)
  expect(service.calls).toEqual([
    expect.objectContaining({ query: expect.objectContaining({ startTime: "1767225600000" }) }),
  ])
  expect(
    (await runCli(["personal", "api", "member-change-logs", "--start-time", "soon", "--json"], { service })).code,
  ).toBe(2)
})

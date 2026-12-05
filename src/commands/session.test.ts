import { brokenKeyring, memoryKeyring } from "@wirecat/cli-base"
import { ProfileTokenStore } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { IDENTITY } from "../identity.js"
import { FAKE_MEMBER, FAKE_TOKEN, fakeLinkedIn } from "../testing/fake-linkedin.js"
import { runCli } from "../testing/harness.js"

it("session start checks the token with memberAuthorizations before keeping it; status, list and end", async () => {
  const keyring = memoryKeyring()
  const service = fakeLinkedIn()
  const started = await runCli(["personal", "session", "start", "--json"], { keyring, service, stdin: FAKE_TOKEN })
  expect(started.json().item).toMatchObject({
    verified: true,
    id: FAKE_MEMBER,
    consented_at: "2026-01-01T00:00:00.000Z",
  })
  expect(service.calls).toEqual([
    expect.objectContaining({
      path: "/rest/memberAuthorizations",
      query: { q: "memberAndApplication" },
      headers: expect.objectContaining({ "linkedin-version": "202312", "x-restli-protocol-version": "2.0.0" }),
    }),
  ])
  expect(service.refusals).toEqual([])
  const status = await runCli(["personal", "session", "status", "--check", "--json"], { keyring, service })
  expect(status.json().item).toMatchObject({ state: "saved", token_from: "keyring", verified: true })
  expect((await runCli(["session", "list", "--json"], { keyring })).json().items).toContainEqual(
    expect.objectContaining({ profile: "personal", signed_in: true }),
  )
  expect((await runCli(["personal", "session", "end", "--json"], { keyring })).code).toBe(0)
  const ended = await runCli(["personal", "session", "status", "--json"], { keyring })
  expect(ended.json().item).toMatchObject({ state: "missing" })
})

it("session start --help says the EEA limit before the steps that make a token", async () => {
  const { out } = await runCli(["personal", "session", "start", "--help"])
  const eea = out.indexOf("Only for LinkedIn members in the EEA and Switzerland\n")
  expect(eea).toBeGreaterThan(-1)
  for (const step of [
    "Member Data Portability (Member) Default Company",
    "Member Data Portability API (Member)",
    "OAuth Token Generator",
    "r_dma_portability_self_serve",
  ])
    expect(out.indexOf(step, eea)).toBeGreaterThan(eea)
})

it("session start --credential-storage file keeps the token in a private file instead of the keyring", async () => {
  const keyring = memoryKeyring()
  const started = await runCli(["personal", "session", "start", "--credential-storage", "file", "--json"], {
    keyring,
    stdin: FAKE_TOKEN,
  })
  expect(started.json().item).toMatchObject({ stored_in: "file" })
  const status = await runCli(["personal", "session", "status", "--json"], { keyring })
  expect(status.json().item).toMatchObject({ token_from: "file" })
  expect((await runCli(["personal", "session", "end", "--json"], { keyring })).json().item).toMatchObject({
    ended: expect.arrayContaining(["file"]),
  })
})

it("session start without a working keyring keeps the token in a private file, and says so on stderr", async () => {
  const keyring = brokenKeyring()
  const started = await runCli(["personal", "session", "start", "--json"], { keyring, stdin: FAKE_TOKEN })
  expect(started.json().item).toMatchObject({ stored_in: "file" })
  expect(started.err).toContain("keyring")
  expect(new ProfileTokenStore({ app: IDENTITY, keyring }).signedIn("personal")).toBe(true)
  expect((await runCli(["personal", "session", "end", "--json"], { keyring })).code).toBe(0)
  expect(new ProfileTokenStore({ app: IDENTITY, keyring }).signedIn("personal")).toBe(false)
})

it("session start refuses a storage it does not know, before asking for the token", async () => {
  const { code, err } = await runCli(["personal", "session", "start", "--credential-storage", "vault", "--json"])
  expect(code).toBe(2)
  expect(err).toContain("--credential-storage takes keyring or file")
})

it("a token LinkedIn refuses at session start says what to check, the EEA limit included, and nothing is kept", async () => {
  const keyring = memoryKeyring()
  const refused = await runCli(["personal", "session", "start", "--json"], { keyring, stdin: "wrong0token" })
  expect(refused.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.token-refused" } })
  for (const hint of ["copied whole", "OAuth Token Generator", "EEA or Switzerland"])
    expect(JSON.stringify(refused.json())).toContain(hint)
  expect(refused.err).not.toContain("wrong0token")
  const status = await runCli(["personal", "session", "status", "--json"], { keyring })
  expect(status.json().item).toMatchObject({ state: "missing" })
})

it("a token LinkedIn names no member for is refused, and nothing is kept", async () => {
  const keyring = memoryKeyring()
  const service = fakeLinkedIn({ noMember: true })
  const refused = await runCli(["personal", "session", "start", "--json"], { keyring, service, stdin: FAKE_TOKEN })
  expect(refused.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.no-member" } })
  const status = await runCli(["personal", "session", "status", "--json"], { keyring })
  expect(status.json().item).toMatchObject({ state: "missing" })
})

it("a saved token that expired is session.expired at the next read", async () => {
  const service = fakeLinkedIn({ failWith: 401 })
  const expired = await runCli(["personal", "api", "member-authorizations", "--json"], { service })
  expect(expired.code).toBe(4)
  expect(expired.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.expired" } })
  expect(JSON.stringify(expired.json())).toContain("session start")
})

it("session status --check on a saved token LinkedIn now refuses is session.expired, not a sign-in hint", async () => {
  const service = fakeLinkedIn({ failWith: 401 })
  const checked = await runCli(["personal", "session", "status", "--check", "--json"], { service })
  expect(checked.json()).toMatchObject({ error: { code: "authentication_error", reason: "session.expired" } })
  expect(JSON.stringify(checked.json())).toContain("run `lnkd personal session start` again")
})

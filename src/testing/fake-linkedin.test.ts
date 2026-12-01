import { expect, it } from "vitest"
import { FAKE_TOKEN, fakeLinkedIn } from "./fake-linkedin.js"

const BASE = "https://api.linkedin.com/rest"
const HEADERS = { authorization: `Bearer ${FAKE_TOKEN}`, "linkedin-version": "202312" }

const get = async (
  service: ReturnType<typeof fakeLinkedIn>,
  path: string,
  headers: Record<string, string> = HEADERS,
) => {
  const response = await service.fetch(`${BASE}${path}`, { headers })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

it("refuses a missing or wrong token with 401", async () => {
  const service = fakeLinkedIn()
  expect(
    (await get(service, "/memberAuthorizations?q=memberAndApplication", { "linkedin-version": "202312" })).status,
  ).toBe(401)
  expect(
    (await get(service, "/memberAuthorizations?q=memberAndApplication", { ...HEADERS, authorization: "Bearer nope" }))
      .status,
  ).toBe(401)
})

it("refuses a missing or other Linkedin-Version with 426", async () => {
  const service = fakeLinkedIn()
  const { authorization } = HEADERS
  expect((await get(service, "/memberSnapshotData?q=criteria", { authorization })).status).toBe(426)
  expect(
    (await get(service, "/memberSnapshotData?q=criteria", { authorization, "linkedin-version": "202401" })).status,
  ).toBe(426)
})

it("answers one element per snapshot page, and LinkedIn's 404 past the last one", async () => {
  const service = fakeLinkedIn()
  const first = await get(service, "/memberSnapshotData?q=criteria&domain=INBOX&start=0")
  expect(first.status).toBe(200)
  expect(first.body.elements).toHaveLength(1)
  expect(first.body.elements).toEqual([expect.objectContaining({ snapshotDomain: "INBOX" })])
  const end = await get(service, "/memberSnapshotData?q=criteria&domain=INBOX&start=2")
  expect(end).toEqual({ status: 404, body: { message: "No data found for this memberId.", status: 404 } })
  expect((await get(service, "/memberSnapshotData?q=criteria&domain=INVITATIONS")).status).toBe(404)
})

it("refuses an unknown domain, an unknown parameter and a count outside 1 to 50 with 400, code and all", async () => {
  const service = fakeLinkedIn()
  expect(await get(service, "/memberSnapshotData?q=criteria&domain=EVENTS")).toMatchObject({
    status: 400,
    body: { code: expect.any(String), message: expect.any(String), status: 400 },
  })
  expect((await get(service, "/memberSnapshotData?q=criteria&domain=Events")).status).toBe(404)
  expect((await get(service, "/memberSnapshotData?q=criteria&page=1")).status).toBe(400)
  expect((await get(service, "/memberChangeLogs?q=memberAndApplication&count=0")).status).toBe(400)
  expect((await get(service, "/memberChangeLogs?q=memberAndApplication&count=51")).status).toBe(400)
  expect(service.refusals).toHaveLength(4)
})

it("reaches no host but LinkedIn's", async () => {
  const service = fakeLinkedIn()
  await expect(
    service.fetch("https://www.linkedin.com/rest/memberAuthorizations", { headers: HEADERS }),
  ).rejects.toThrow()
})

it("takes count on a snapshot page, as LinkedIn's own next link carries it", async () => {
  const service = fakeLinkedIn()
  expect((await get(service, "/memberSnapshotData?count=10&domain=PROFILE&q=criteria&start=0")).status).toBe(200)
})

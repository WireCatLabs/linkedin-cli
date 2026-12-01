import type { SchemaNode } from "@wirecat/cli-base/codegen/runtime"
import { expect, it } from "vitest"
import { MANIFEST } from "../linkedin/manifest.js"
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

it("writes its next link as LinkedIn's sample does, count included, and answers it", async () => {
  const service = fakeLinkedIn()
  const first = await get(service, "/memberSnapshotData?q=criteria&domain=INBOX")
  const next = (first.body.paging as { links: { rel: string; href: string }[] }).links.find((one) => one.rel === "next")
  expect(next?.href).toBe("/rest/memberSnapshotData?count=10&domain=INBOX&q=criteria&start=1")
  expect((await get(service, (next?.href ?? "").replace(/^\/rest/, ""))).status).toBe(200)
})

it("accepts every parameter the manifest offers", async () => {
  const service = fakeLinkedIn()
  const sample = (schema: SchemaNode): string => {
    if (schema.type === "string") return String(schema.default ?? schema.enum?.[0] ?? "x")
    if (schema.type === "integer") return String(schema.minimum ?? 0)
    throw new Error(`no sample for ${schema.type}`)
  }
  for (const operation of MANIFEST.operations) {
    if (operation.binding.kind !== "http") throw new Error("the manifest has HTTP operations only")
    const query = new URLSearchParams(
      operation.parameters.map((one): [string, string] => [one.name, sample(one.schema)]),
    )
    const answered = await get(service, `${operation.binding.path}?${query}`)
    expect([200, 404], operation.id).toContain(answered.status)
  }
  expect(service.refusals).toEqual([])
})

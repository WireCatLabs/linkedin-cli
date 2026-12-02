import { expect, it } from "vitest"
import { FAKE_TOKEN, fakeLinkedIn } from "../testing/fake-linkedin.js"
import { serviceFetch } from "./call.js"

it("a request to any host but api.linkedin.com is refused before it is sent", async () => {
  const service = fakeLinkedIn()
  const send = serviceFetch({ fetch: service.fetch })
  await expect(
    send("https://www.linkedin.com/rest/memberAuthorizations?q=memberAndApplication", {
      headers: { authorization: `Bearer ${FAKE_TOKEN}` },
    }),
  ).rejects.toThrow()
  expect(service.calls).toEqual([])
  const answered = await send("https://api.linkedin.com/rest/memberAuthorizations?q=memberAndApplication", {
    headers: { authorization: `Bearer ${FAKE_TOKEN}`, "linkedin-version": "202312" },
  })
  expect(answered.status).toBe(200)
  expect(service.calls).toHaveLength(1)
})

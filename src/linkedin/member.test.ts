import type { ServiceApiCall } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { memberOf } from "./member.js"

const answering = (answer: unknown) => (async () => answer) as unknown as ServiceApiCall

it("reads the member and the consent time from LinkedIn's sample answer", async () => {
  const answer = {
    elements: [
      {
        memberComplianceAuthorizationKey: {
          developerApplication: "urn:li:developerApplication:123456",
          member: "urn:li:person:123ABC",
        },
        regulatedAt: 1698382869085,
        memberComplianceScopes: ["DMA"],
      },
    ],
  }
  expect(await memberOf(answering(answer))).toEqual({
    id: "urn:li:person:123ABC",
    consented_at: "2023-10-27T05:01:09.085Z",
  })
})

it("an answer that names no member is session.no-member, whatever its shape", async () => {
  for (const answer of [null, "", {}, { elements: null }, { elements: [] }, { elements: [null] }, { elements: [{}] }])
    await expect(memberOf(answering(answer))).rejects.toMatchObject({ details: { reason: "session.no-member" } })
})

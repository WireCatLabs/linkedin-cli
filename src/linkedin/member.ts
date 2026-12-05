import { CliError } from "@wirecat/cli-base"
import type { ServiceApiCall } from "@wirecat/cli-core"
import { isRecord } from "./http.js"

// A type, not an interface: session start keeps it as a record, which needs the index signature a type has.
export type Member = {
  /** `urn:li:person:…` */
  id: string
  consented_at?: string
}

/**
 * The member a token belongs to, from `memberAuthorizations`, and since when they consented. An answer that names
 * none, as for a token without the portability product, is refused.
 */
export const memberOf = async (call: ServiceApiCall): Promise<Member> => {
  const answer = await call("memberAuthorizations", {
    path: {},
    query: { q: "memberAndApplication" },
    headers: {},
    fields: {},
  })
  const [first] = isRecord(answer) && Array.isArray(answer.elements) ? answer.elements : []
  const key = isRecord(first) ? first.memberComplianceAuthorizationKey : undefined
  const member = isRecord(key) ? key.member : undefined
  if (typeof member !== "string" || member === "")
    throw new CliError(
      "authentication_error",
      "LinkedIn named no member for this token: make it with the Member Data Portability API (Member) product " +
        "and the scope r_dma_portability_self_serve",
      { reason: "session.no-member" },
    )
  const regulatedAt = isRecord(first) ? first.regulatedAt : undefined
  return {
    id: member,
    ...(typeof regulatedAt === "number" ? { consented_at: new Date(regulatedAt).toISOString() } : {}),
  }
}

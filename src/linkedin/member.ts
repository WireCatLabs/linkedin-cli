import { CliError } from "@wirecat/cli-base"

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

/**
 * The member a `memberAuthorizations` answer names (`urn:li:person:…`), and since when they consented. An answer that
 * names none, as for a token without the portability product, is refused.
 */
export const memberOf = (answer: unknown): { id: string; consented_at?: string } => {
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

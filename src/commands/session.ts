import { CliError } from "@wirecat/cli-base"
import { tokenSessionCommand } from "@wirecat/cli-core"
import type { Command } from "commander"
import { configuration } from "../config.js"
import { contextOf } from "../context.js"
import { IDENTITY, SERVICE } from "../identity.js"
import { linkedinFailure, signInFailure } from "../linkedin/http.js"
import { linkedinCall, serviceFetch } from "./api.js"

const GUIDE = `## Only for LinkedIn members in the EEA and Switzerland

LinkedIn gives this API only to members located in the European Economic Area or Switzerland. Outside them, LinkedIn
refuses the token; download your archive from LinkedIn's settings instead.

## Make your own LinkedIn token (about five minutes, once)

1. Open the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps/new) and create an app. For
   **LinkedIn Page**, choose **Member Data Portability (Member) Default Company**.
2. In the app's **Products** tab, request **Member Data Portability API (Member)** and accept its terms.
3. Open the [OAuth Token Generator](https://www.linkedin.com/developers/tools/oauth/token-generator), pick your app,
   choose the scope **r_dma_portability_self_serve**, sign in and allow it.
4. Copy the access token and paste it here. lnkd only reads; the app and the token are yours alone, never shared.`

interface Authorization {
  elements?: { memberComplianceAuthorizationKey?: { member?: unknown }; regulatedAt?: unknown }[]
}

/**
 * cli-core's `manifestVerify` takes no headers and no failure hook, and every DMA read needs `Linkedin-Version`, so
 * the check is the same read the `api` group sends, with lnkd's own refusals.
 */
export const sessionCommand = (): Command =>
  tokenSessionCommand({
    app: IDENTITY,
    service: SERVICE,
    resolveSettings: configuration.resolveSettings,
    token: "access token",
    about:
      "Only for LinkedIn members in the EEA and Switzerland: an access token from your own LinkedIn app with the " +
      "Member Data Portability API (Member), scope r_dma_portability_self_serve.",
    guide: GUIDE,
    endNote: "It leaves your LinkedIn app and its token as they are; revoke the token on LinkedIn to end it there.",
    verify: async (command, token) => {
      // The same check runs for `session status --check`, where a 401 means a saved token that expired.
      const failure = command.name() === "start" ? signInFailure : linkedinFailure
      const call = linkedinCall(command, () => token, serviceFetch(contextOf(command).environment), failure)
      const answer = (await call("memberAuthorizations", {
        path: {},
        query: { q: "memberAndApplication" },
        headers: {},
        fields: {},
      })) as Authorization
      const [first] = answer.elements ?? []
      const member = first?.memberComplianceAuthorizationKey?.member
      if (typeof member !== "string" || member === "")
        throw new CliError(
          "authentication_error",
          "LinkedIn named no member for this token: make it with the Member Data Portability API (Member) product " +
            "and the scope r_dma_portability_self_serve",
          { reason: "session.no-member" },
        )
      const since = typeof first?.regulatedAt === "number" ? new Date(first.regulatedAt).toISOString() : undefined
      return { id: member, account: { id: member, ...(since ? { consented_at: since } : {}) } }
    },
  })

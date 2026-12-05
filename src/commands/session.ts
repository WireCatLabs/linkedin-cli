import { tokenSessionCommand } from "@wirecat/cli-core"
import type { Command } from "commander"
import { configuration } from "../config.js"
import { contextOf } from "../context.js"
import { IDENTITY, SERVICE } from "../identity.js"
import { linkedinCall, serviceFetch } from "../linkedin/call.js"
import { linkedinFailure, signInFailure } from "../linkedin/http.js"
import { memberOf } from "../linkedin/member.js"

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

/**
 * Where a member removes an app's access, which is how this token ends at LinkedIn: Settings & Privacy, Data privacy,
 * Permitted Services (https://www.linkedin.com/help/linkedin/answer/a519947/third-party-applications-data-use).
 */
const REVOKE =
  "to end the token on LinkedIn, " +
  "remove your app under Permitted Services: https://www.linkedin.com/psettings/permitted-services"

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
      "an access token from your own LinkedIn app with the Member Data Portability API (Member), scope " +
      "r_dma_portability_self_serve",
    guide: GUIDE,
    endNote: `It leaves your LinkedIn app and its token as they are; ${REVOKE}`,
    verify: async (command, token, _events, _site, mode) => {
      // `session status --check` runs the same check, where a 401 means a saved token that expired.
      const failure = mode === "start" ? signInFailure : linkedinFailure
      const call = linkedinCall({ fetch: serviceFetch(contextOf(command).environment), token: () => token, failure })
      const member = await memberOf(call)
      return { id: member.id, account: member }
    },
  })

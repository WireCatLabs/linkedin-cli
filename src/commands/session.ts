import { CliError, isCliError } from "@wirecat/cli-base"
import { type TokenEntry, tokenSessionCommand } from "@wirecat/cli-core"
import type { Command } from "commander"
import { configuration } from "../config.js"
import { contextOf } from "../context.js"
import { IDENTITY, SERVICE } from "../identity.js"
import { linkedinCall, serviceFetch } from "../linkedin/call.js"
import { linkedinFailure } from "../linkedin/http.js"
import { memberOf } from "../linkedin/member.js"
import { type Poster, posterOf } from "../linkedin/posts.js"
import { encodeSignIn, signInFrom } from "../sign-in.js"
import { worded } from "./words.js"

const GUIDE = `## Only for LinkedIn members in the EEA and Switzerland

LinkedIn gives this API only to members located in the European Economic Area or Switzerland. Outside them, LinkedIn
refuses the token; download your archive from LinkedIn's settings instead.

## Make your own LinkedIn token (about five minutes, once)

1. Open the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps/new) and create an app. For
   **LinkedIn Page**, choose **Member Data Portability (Member) Default Company**.
2. In the app's **Products** tab, request **Member Data Portability API (Member)** and accept its terms.
3. Open the [OAuth Token Generator](https://www.linkedin.com/developers/tools/oauth/token-generator), pick your app,
   choose the scope **r_dma_portability_self_serve**, sign in and allow it.
4. Copy the access token and paste it here. lnkd only reads with it; the app and the token are yours alone, never
   shared.

## To post: a second app and a second profile

LinkedIn does not add posting to the data portability app, so posting needs an app of its own and a profile of its
own, such as \`personal-post\` beside \`personal\`. LinkedIn's API terms ask you not to make several apps for the
same use. This one has a different use, posting instead of a copy of your data.

1. Create a second app in the [LinkedIn Developer Portal](https://www.linkedin.com/developers/apps/new), with a
   LinkedIn Page you administer.
2. In its **Products** tab, add **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**.
3. In the [OAuth Token Generator](https://www.linkedin.com/developers/tools/oauth/token-generator), pick that app and
   the scopes **openid**, **profile** and **w_member_social**. The token lasts 60 days.
4. Run \`lnkd personal-post session start\` and paste it. lnkd posts only when you run posts create and answer yes.`

/**
 * Where a member removes an app's access, which is how this token ends at LinkedIn: Settings & Privacy, Data privacy,
 * Permitted Services (https://www.linkedin.com/help/linkedin/answer/a519947/third-party-applications-data-use).
 */
const REVOKE =
  "To end the token on LinkedIn, " +
  "remove your app under Permitted Services: https://www.linkedin.com/psettings/permitted-services"

const ENTRY: TokenEntry = {
  write: (token, { account }) =>
    account.can === "posts"
      ? encodeSignIn(token, {
          author: String(account.id),
          ...(typeof account.name === "string" ? { name: account.name } : {}),
        })
      : token,
  read: (saved) => {
    const { token, poster } = signInFrom(saved, `${IDENTITY.envPrefix}_TOKEN`)
    return { token, ...(poster ? { account: poster.author } : {}) }
  },
}

const BOTH_SETUPS =
  "make it in the OAuth Token Generator for your app: with the scope r_dma_portability_self_serve to read your " +
  "data, or with openid profile w_member_social to post"

const NEITHER = `LinkedIn refused this token both for data portability and for posting: ${BOTH_SETUPS}`

/**
 * A 401 on a token just pasted is rarely an expiry: more often a token cut short, one from another app, or a member
 * LinkedIn does not offer data portability to. A posting token gets 403 there, not 401 (FIND-2997).
 */
const startFailure: typeof linkedinFailure = (status, answer, operation) =>
  status === 401
    ? new CliError(
        "authentication_error",
        `LinkedIn refused this token: check that it is copied whole and ${BOTH_SETUPS}. Data portability is offered ` +
          "only to members in the EEA or Switzerland",
        { status, reason: "session.token-refused" },
      )
    : linkedinFailure(status, answer, operation)

const posterAccount = (poster: Poster) => ({
  id: poster.author,
  account: { ...poster, id: poster.author, can: "posts" },
})

/**
 * cli-core's `manifestVerify` takes no headers and no failure hook, and every DMA read needs `Linkedin-Version`, so
 * the check is the same read the `api` group sends, with lnkd's own refusals. A posting app's token answers 403 there
 * (FIND-2997), and is then asked whose it is through OpenID Connect.
 */
const verify = async (command: Command, token: string, mode?: "start" | "check") => {
  const { environment, profile, tokens } = contextOf(command)
  const fetch = serviceFetch(environment)
  // `session status --check` on a posting profile asks only whose token it is: memberAuthorizations would answer
  // its expiry with the data portability steps.
  const saved = mode === "check" ? tokens.read(profile) : undefined
  if (saved && signInFrom(saved, tokens.variable).poster) return posterAccount(await posterOf(fetch, token))
  // On a saved token a 401 means it expired.
  const failure = mode === "start" ? startFailure : linkedinFailure
  const call = linkedinCall({ fetch, token: () => token, failure })
  try {
    const member = await memberOf(call)
    return { id: member.id, account: member }
  } catch (error) {
    if (!isCliError(error) || error.details.status !== 403) throw error
  }
  try {
    return posterAccount(await posterOf(fetch, token))
  } catch (error) {
    if (isCliError(error) && error.details.status === 403)
      throw new CliError("authentication_error", NEITHER, { status: 403, reason: "session.token-refused" })
    throw error
  }
}

export const sessionCommand = (): Command =>
  tokenSessionCommand({
    app: IDENTITY,
    service: SERVICE,
    resolveSettings: configuration.resolveSettings,
    token: "access token",
    about:
      "an access token from your own LinkedIn app, one per profile: the Member Data Portability API (Member) with " +
      "scope r_dma_portability_self_serve to read your data, or Share on LinkedIn with scopes openid profile " +
      "w_member_social to post",
    guide: GUIDE,
    endNote: `It leaves your LinkedIn app and its token as they are. ${REVOKE}`,
    entry: ENTRY,
    verify: async (command, token, _events, _site, mode) =>
      verify(command, token, mode).catch((error: unknown) => {
        throw worded(error, contextOf(command).profile)
      }),
  })

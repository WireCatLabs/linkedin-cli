import { CliError, type StoredCredential } from "@wirecat/cli-base"
import * as v from "valibot"
import { IDENTITY } from "./identity.js"
import type { Poster } from "./linkedin/posts.js"

// LinkedIn gives data portability and posting to different apps (FIND-2996), so a profile holds one of two tokens. A
// data portability profile's entry is the token alone, as before posting existed; a posting profile's entry keeps the
// author `session start` read beside its token, so no post costs a /v2/userinfo call.

export interface SignIn {
  token: string
  /** Set for a posting profile only. */
  poster?: Poster
  /** The variable the token came from, which serves every profile as a data portability token. */
  variable?: string
}

const POSTING = v.strictObject({
  token: v.pipe(v.string(), v.minLength(1)),
  can: v.literal("posts"),
  author: v.pipe(v.string(), v.startsWith("urn:li:person:")),
  name: v.optional(v.string()),
})

const UNREADABLE = () =>
  new CliError("authentication_error", "this profile's saved sign-in cannot be read; run session start again", {
    reason: "session.unreadable",
  })

export const encodeSignIn = (token: string, poster: Poster): string =>
  JSON.stringify({ token, can: "posts", author: poster.author, ...(poster.name ? { name: poster.name } : {}) })

/** A LinkedIn token never starts with a brace, so an entry that does is a posting profile's. */
export const decodeSignIn = (secret: string): SignIn => {
  if (!secret.startsWith("{")) return { token: secret }
  let parsed: unknown
  try {
    parsed = JSON.parse(secret)
  } catch {
    parsed = undefined
  }
  const result = v.safeParse(POSTING, parsed)
  if (!result.success) throw UNREADABLE()
  const { token, author, name } = result.output
  return { token, poster: { author, ...(name ? { name } : {}) } }
}

/**
 * A profile's sign-in from where its token was found. `<PREFIX>_TOKEN` serves every profile, so it is only ever a
 * data portability token: a posting sign-in there would post as whichever profile runs.
 */
export const signInFrom = (saved: StoredCredential, variable: string): SignIn => {
  if (saved.source !== "environment") return decodeSignIn(saved.secret)
  if (saved.secret.startsWith("{"))
    throw new CliError("configuration_error", `${variable} takes a LinkedIn access token, not a saved sign-in`, {
      reason: "session.unreadable",
    })
  return { token: saved.secret, variable }
}

const DMA_SETUP = (profile: string) =>
  `sign in another profile with a token of your Member Data Portability app: ${IDENTITY.command} <name> session start. ` +
  `${IDENTITY.command} ${profile} session start --help shows both setups`

const POSTING_SETUP = (profile: string) =>
  "posting needs a second LinkedIn app with Share on LinkedIn and Sign In with LinkedIn using OpenID Connect, and a " +
  `profile of its own: ${IDENTITY.command} <name> session start with that app's token. ` +
  `${IDENTITY.command} ${profile} session start --help shows the steps`

/** sync and the api group read data portability, which a posting app's token cannot (403 live, FIND-2997). */
export const postingOnly = (profile: string) =>
  new CliError(
    "authentication_error",
    `profile ${profile} signed in with a posting token, which LinkedIn's data portability API refuses. ${DMA_SETUP(profile)}`,
    { reason: "session.posting-only" },
  )

/** A data portability token cannot post: LinkedIn gives that app no other product (FIND-2996). */
export const notPosting = (profile: string, variable?: string) =>
  new CliError(
    "authentication_error",
    variable
      ? `${variable} is set and serves every profile as a data portability token, which cannot post. Unset it to ` +
          `post with ${profile}'s own sign-in`
      : `profile ${profile} has no posting token: it reads LinkedIn's data portability API, which cannot post. ` +
          POSTING_SETUP(profile),
    { reason: "session.not-posting" },
  )
